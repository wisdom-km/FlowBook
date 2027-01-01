import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { DB_SCHEMA_VERSION, hasZipMagic, readManifest } from "@flowbook/core";
import { exportFlowbook } from "../src/adapters/backup/flowbookExport";
import { restoreFlowbook } from "../src/adapters/backup/flowbookRestore";
import { decodeText, encodeText, unpackZip } from "../src/adapters/backup/zipArchive";
import { exportAccountantPack } from "../src/adapters/export/accountantPackager";
import { MIGRATIONS, migrate, readUserVersion } from "../src/adapters/sqlite/migrations";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const now = "2026-12-27T00:00:00.000Z";
const logger = { info() {}, warn() {}, error() {} };
const pdf = encodeText("%PDF-1.4\nS151-BYTE-LEVEL-FIXTURE\n%%EOF\n");
const originalImage = new Uint8Array(524289).fill(42);
const legacyPdfPath = "receipts/s151-whole.pdf";
const legacyImagePath = "receipts/s151-recompressed.jpg";

function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-s151-"));
  const fs = nodeFileSystem();
  const dbPath = path.join(dir, "synthetic.db");
  const filesRoot = path.join(dir, "files");
  const db = openNodeSqlExecutor(dbPath);
  migrate(db, MIGRATIONS.slice(0, 1));
  db.runSync("INSERT INTO workspaces(id,type,name,base_currency,created_at) VALUES ('c','company','S151','CNY',?)", now);
  db.runSync(`INSERT INTO journal_entries(id,workspace_id,entry_kind,tx_date,accrual_period,description,approval_status,created_by,created_at,updated_at)
    VALUES ('e','c','standard','2026-12-12','2026-12','S151 sample','posted','synthetic',?,?)`, now, now);
  for (const [id, rel] of [["p", legacyPdfPath], ["i", legacyImagePath]]) {
    db.runSync(`INSERT INTO attachments(id,entry_id,workspace_id,rel_path,doc_type,invoice_no,verified)
      VALUES (?,'e','c',?,'receipt','S151-PRIVATE-METADATA',1)`, id, rel);
  }
  fs.writeBytes(path.join(filesRoot, legacyPdfPath), pdf);
  fs.writeBytes(path.join(filesRoot, legacyImagePath), originalImage);
  const cleanup = () => { db.closeSync(); rmSync(dir, { recursive: true, force: true }); };
  return { dir, fs, dbPath, filesRoot, db, cleanup };
}

function pack(f: ReturnType<typeof fixture>) {
  const exported = exportFlowbook({ ...f, nowIso: now, requestId: "s151-export", logger,
    imageCompressor: { compress: () => encodeText("S151-LOSSY-LEGACY-IMAGE") } });
  if (!exported.ok) throw new Error(exported.error.message);
  const unpacked = unpackZip(exported.value.bytes);
  if (!unpacked.ok) throw new Error(unpacked.error.message);
  return { bytes: exported.value.bytes, members: unpacked.value };
}

it("benchmarks the actual legacy ZIP and demonstrates why it cannot carry the private vault", () => {
  const f = fixture();
  try {
    expect(readUserVersion(f.db)).toBe(1);
    migrate(f.db, MIGRATIONS.filter(step => step.version <= 2));
    expect(readUserVersion(f.db)).toBe(2);
    const { bytes, members } = pack(f);
    expect(hasZipMagic(bytes)).toBe(true);
    expect(members[legacyPdfPath]).toEqual(pdf);
    expect(decodeText(members[legacyImagePath]!)).toBe("S151-LOSSY-LEGACY-IMAGE");
    expect(f.fs.readBytes(path.join(f.filesRoot, legacyImagePath))).toEqual(originalImage);
    const snapshot = path.join(f.dir, "extract.db");
    f.fs.writeBytes(snapshot, members["ledger.db"]!);
    const db = openNodeSqlExecutor(snapshot);
    try {
      expect(db.getFirstSync("SELECT invoice_no, verified FROM attachments WHERE id='p'")).toEqual({
        invoice_no: "S151-PRIVATE-METADATA", verified: 1,
      });
      expect(db.getAllSync("PRAGMA table_info(attachments)").map(row => (row as { name: string }).name))
        .not.toEqual(expect.arrayContaining(["owner_id", "approval_revision"]));
    } finally { db.closeSync(); }
  } finally { f.cleanup(); }
});

it("observes that the actual legacy accountant pack uses whole bytes and no page grant", () => {
  const f = fixture();
  try {
    migrate(f.db);
    const result = exportAccountantPack({ ...f, workspaceId: "c", period: "2026-12", nowIso: now, requestId: "s151-accountant", logger });
    if (!result.ok) throw new Error(result.error.message);
    const unzipped = unpackZip(result.value.bytes);
    if (!unzipped.ok) throw new Error(unzipped.error.message);
    expect(unzipped.value[legacyPdfPath]).toEqual(pdf);
    expect(JSON.parse(decodeText(unzipped.value["manifest.json"]!))).toMatchObject({
      kind: "accountant_pack", workspaceId: "c", period: "2026-12",
    });
  } finally { f.cleanup(); }
});

it("restores both the ledger and an overwritten PDF on a later attachment fault", () => {
  const f = fixture();
  try {
    migrate(f.db);
    const input = pack(f);
    const packagePath = path.join(f.dir, "synthetic.flowbook");
    f.fs.writeBytes(packagePath, input.bytes);
    const targetRoot = path.join(f.dir, "destination-files");
    const targetDb = path.join(f.dir, "destination.db");
    const previousLedger = encodeText("S151-DURABLE-DESTINATION-SENTINEL");
    const previousPdf = encodeText("S151-PREVIOUS-DESTINATION-PDF");
    f.fs.writeBytes(targetDb, previousLedger);
    f.fs.writeBytes(path.join(targetRoot, legacyPdfPath), previousPdf);
    const failed = restoreFlowbook({ fs: { ...f.fs, writeBytes(file, bytes) {
      if (file === path.join(targetRoot, legacyImagePath)) throw new Error("simulated later attachment write failure");
      f.fs.writeBytes(file, bytes);
    } }, packagePath, dbPath: targetDb, filesRoot: targetRoot, snapshotDir: path.join(f.dir, "snapshot"),
    now: () => new Date(now), requestId: "s151-restore-fault", logger, prepareDatabase: file => {
      const db = openNodeSqlExecutor(file);
      try { migrate(db); } finally { db.closeSync(); }
    } });
    expect(failed.ok).toBe(false);
    expect(f.fs.readBytes(targetDb)).toEqual(previousLedger);
    expect(f.fs.readBytes(path.join(targetRoot, legacyPdfPath))).toEqual(previousPdf);
    expect(f.fs.exists(path.join(targetRoot, legacyImagePath))).toBe(false);
  } finally { f.cleanup(); }
});

it("keeps unsupported protected format markers out of the v1 reader", () => {
  expect(readManifest(JSON.stringify({ kind: "flowbook", schemaVersion: 2, exportedAt: now,
    entriesCount: 1, referencedAttachments: [] })).ok).toBe(false);
  expect(hasZipMagic(encodeText("S151-OPAQUE-ENVELOPE-TEST-MARKER"))).toBe(false);
  // Marker probe only. It does not define or test a protected container.
});

it("records that legacy migrate alone does not reject an unknown higher database version", () => {
  const f = fixture();
  try {
    migrate(f.db);
    const futureVersion = DB_SCHEMA_VERSION + 1;
    f.db.execSync(`PRAGMA user_version = ${futureVersion};`);
    expect(() => migrate(f.db)).not.toThrow();
    expect(readUserVersion(f.db)).toBe(futureVersion);
  } finally { f.cleanup(); }
});

it("restores legacy v2 ledgers, v3 reminders and v4 typed reminders through the real ZIP restore path", () => {
  const f = fixture();
  try {
    migrate(f.db, MIGRATIONS.filter(step => step.version <= 2));
    const restoreAt = (label: string) => {
      const packagePath = path.join(f.dir, label + ".flowbook");
      const dbPath = path.join(f.dir, label + ".db");
      f.fs.writeBytes(packagePath, pack(f).bytes);
      const destination = openNodeSqlExecutor(dbPath);
      try { migrate(destination); } finally { destination.closeSync(); }
      const restored = restoreFlowbook({ fs: f.fs, packagePath, dbPath, filesRoot: path.join(f.dir, label),
        snapshotDir: path.join(f.dir, "snapshot"), now: () => new Date(now), requestId: label, logger,
        prepareDatabase(file) {
          const db = openNodeSqlExecutor(file);
          try { migrate(db); } finally { db.closeSync(); }
        } });
      if (!restored.ok) throw new Error(restored.error.message);
      const reopened = openNodeSqlExecutor(dbPath);
      migrate(reopened);
      return reopened;
    };
    const old = restoreAt("old");
    try {
      expect(readUserVersion(old)).toBe(DB_SCHEMA_VERSION);
      expect(old.getFirstSync("SELECT COUNT(*) AS n FROM local_reminders")).toEqual({ n: 0 });
      expect(old.getFirstSync("SELECT id FROM journal_entries")).toEqual({ id: "e" });
    } finally { old.closeSync(); }
    migrate(f.db, MIGRATIONS.filter(step => step.version <= 3));
    f.db.runSync("INSERT INTO local_reminders VALUES ('r','c','Synthetic reminder','2026-12-27','15:00',100,100,1,'planned')");
    const v3 = restoreAt("v3");
    try {
      expect(readUserVersion(v3)).toBe(DB_SCHEMA_VERSION);
      expect(v3.getFirstSync("SELECT id, workspace_id, state, category FROM local_reminders"))
        .toEqual({ id: "r", workspace_id: "c", state: "planned", category: "reminder" });
    } finally { v3.closeSync(); }
    migrate(f.db);
    f.db.runSync("INSERT INTO workspaces(id,type,name,base_currency,created_at) VALUES ('p','personal','Synthetic personal','CNY',?)", now);
    f.db.runSync("INSERT INTO local_reminders VALUES ('loan','p','Synthetic loan reminder','2026-12-27','15:00',100,100,1,'planned','loan')");
    const modern = restoreAt("modern");
    try {
      expect(readUserVersion(modern)).toBe(DB_SCHEMA_VERSION);
      expect(modern.getFirstSync("SELECT id, workspace_id, state, category FROM local_reminders WHERE id='loan'"))
        .toEqual({ id: "loan", workspace_id: "p", state: "planned", category: "loan" });
    } finally { modern.closeSync(); }
  } finally { f.cleanup(); }
});
