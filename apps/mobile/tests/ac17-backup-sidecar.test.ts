import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ok,
  postStandard,
  type ActorContext,
  type CommandContext,
  type FlowclaimBill,
  type LogFields,
} from "@flowbook/core";
import { LogLine, type AppLogger } from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { exportFlowbook } from "../src/adapters/backup/flowbookExport";
import { exportFlowclaim, importFlowclaim } from "../src/adapters/backup/flowclaimArchive";
import { restoreFlowbook } from "../src/adapters/backup/flowbookRestore";
import { decodeText, encodeText, packZip, unpackZip } from "../src/adapters/backup/zipArchive";
import { migrate } from "../src/adapters/sqlite/migrations";
import type { AccountDraft } from "../src/adapters/sqlite/sqliteCatalog";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { readPreferences, readSessions, writePreferences, writeSessions } from "../src/adapters/storage/sidecarJson";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-24T00:00:00.000Z";
const opened: SqliteLedgerStore[] = [];
const dirs: string[] = [];

function logger(): { app: AppLogger; lines: string[] } {
  const lines: string[] = [];
  const write = (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      lines.push(LogLine.format({ timestamp: NOW, level, event, requestId, module, fields }));
    };
  return { lines, app: { info: write("INFO"), warn: write("WARN"), error: write("ERROR") } };
}

function draft(id: string, workspaceId: string): AccountDraft {
  return {
    id, workspaceId, groupKind: "liquid", name: id, currency: "CNY",
    includeInNetWorth: true, openingBalanceMinor: 0, openingRateE6: 1_000_000,
    billingDay: null, dueDay: null, archivedAt: null, subtype: "wallet",
    bankPresetCode: null, cardLast4: null, creditLimitMinor: null,
  };
}

function actor(): ActorContext {
  return { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p", "ws-c"] };
}

function prepare(temp: string): void {
  const exec = openNodeSqlExecutor(temp);
  try {
    migrate(exec);
    if (!exec.getFirstSync("SELECT count(*) AS n FROM workspaces")) {
      throw new Error("临时库打不开。");
    }
  } finally {
    exec.closeSync();
  }
  writeFileSync(`${temp}-wal`, Buffer.from([1]));
  writeFileSync(`${temp}-shm`, Buffer.from([2]));
}

function ids(dbPath: string): string[] {
  const exec = openNodeSqlExecutor(dbPath);
  try {
    return exec.getAllSync("SELECT id FROM accounts ORDER BY id").map((row) => {
      if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string") {
        throw new Error("账户行无效。");
      }
      return row.id;
    });
  } finally {
    exec.closeSync();
  }
}

describe("AC-17 backup and sidecar", () => {
  afterEach(() => {
    for (const store of opened.splice(0)) {
      store.close();
    }
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("packs a slim flowbook, restores by magic bytes, and keeps the ledger on bad packages", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "flowbook-backup-"));
    dirs.push(dir);
    const dbPath = path.join(dir, "ledger.db");
    const filesRoot = path.join(dir, "files");
    const fs = nodeFileSystem();
    const exec = openNodeSqlExecutor(dbPath);
    const store = openSqliteLedgerStore(exec);
    opened.push(store);
    const who = actor();
    const log = logger();
    const ctx: CommandContext = { actor: who, requestId: "req-backup", logger: log.app, nowIso: NOW };
    expect(store.createWorkspace(who, {
      id: "ws-p", type: "personal", name: "个人", baseCurrency: "CNY",
      themeKey: null, defaultAccountId: null, createdAt: NOW, archivedAt: null,
    }).ok).toBe(true);
    expect(store.createWorkspace(who, {
      id: "ws-c", type: "company", name: "公司", baseCurrency: "CNY",
      themeKey: null, defaultAccountId: null, createdAt: NOW, archivedAt: null,
    }).ok).toBe(true);
    for (const item of [draft("wallet", "ws-p"), draft("spend", "ws-p"), draft("co-spend", "ws-c"), draft("co-cash", "ws-c")]) {
      expect(store.createAccount(who, item).ok).toBe(true);
    }
    expect(postStandard(store, ctx, {
      entryId: "e1", workspaceId: "ws-p", txDate: "2026-12-24", accrualPeriod: "2026-12",
      description: "票据", categoryKind: "expense", categoryId: null,
      paymentAccountId: "wallet", categoryAccountId: "spend", amountMinor: 100,
    }).ok).toBe(true);
    exec.runSync(
      "INSERT INTO attachments (id, entry_id, workspace_id, rel_path, doc_type, verified) VALUES (?, ?, ?, ?, 'receipt', 0)",
      "att-img", "e1", "ws-p", "receipts/big.jpg",
    );
    exec.runSync(
      "INSERT INTO attachments (id, entry_id, workspace_id, rel_path, doc_type, verified) VALUES (?, ?, ?, ?, 'receipt', 0)",
      "att-pdf", "e1", "ws-p", "receipts/note.pdf",
    );
    const image = new Uint8Array(524289);
    image[0] = 9;
    image[524288] = 8;
    const pdf = new Uint8Array(600 * 1024);
    pdf.set(encodeText("%PDF-1.4"), 0);
    fs.writeBytes(path.join(filesRoot, "receipts", "big.jpg"), image);
    fs.writeBytes(path.join(filesRoot, "receipts", "note.pdf"), pdf);
    fs.writeBytes(path.join(filesRoot, "receipts", "orphan.jpg"), encodeText("orphan"));
    fs.writeBytes(path.join(filesRoot, "preferences.json"), encodeText('{"hide":true}'));
    fs.writeBytes(path.join(filesRoot, "chats", "sessions.json"), encodeText("session-secret"));
    fs.writeBytes(path.join(filesRoot, "logs", "flowbook-2026-12-24.log"), encodeText("log-secret"));
    fs.writeBytes(path.join(filesRoot, ".env"), encodeText("API_KEY=sekret"));
    fs.writeBytes(path.join(filesRoot, "secrets.json"), encodeText("secret-file"));
    const compressed: string[] = [];
    const packed = exportFlowbook({
      fs, db: exec, dbPath, filesRoot, nowIso: NOW, requestId: "req-backup", logger: log.app,
      imageCompressor: { compress: (_bytes, rel) => { compressed.push(rel); return encodeText("tiny"); } },
    });
    expect(packed.ok).toBe(true);
    if (!packed.ok) {
      return;
    }
    expect(packed.value.entries).toBe(4);
    expect([...image]).toEqual([...fs.readBytes(path.join(filesRoot, "receipts", "big.jpg")) ?? []]);
    expect(compressed).toEqual(["receipts/big.jpg"]);
    const unzipped = unpackZip(packed.value.bytes);
    expect(unzipped.ok).toBe(true);
    if (!unzipped.ok) {
      return;
    }
    const names = Object.keys(unzipped.value);
    expect(packed.value.bytes[0]).toBe(0x50);
    expect(packed.value.bytes[1]).toBe(0x4b);
    expect(packed.value.bytes[2]).toBe(0x03);
    expect(packed.value.bytes[3]).toBe(0x04);
    expect(names.some((name) => name.includes("sessions.json") || name.includes("logs/") || name.endsWith(".env") || name.includes("secrets") || name.includes("orphan"))).toBe(false);
    expect(unzipped.value["receipts/big.jpg"]).toEqual(encodeText("tiny"));
    expect(unzipped.value["receipts/note.pdf"]).toEqual(pdf);
    expect(decodeText(unzipped.value["preferences.json"] ?? new Uint8Array())).toContain("hide");
    const text = log.lines.join("\n");
    expect(text).toContain("backup_exported");
    expect(text).toContain("kind=flowbook");
    expect(text).toContain("entries=4");
    exec.runSync(
      "INSERT INTO attachments (id, entry_id, workspace_id, rel_path, doc_type, verified) VALUES (?, ?, ?, ?, 'receipt', 0)",
      "att-bad", "e1", "ws-p", "chats/sessions.json",
    );
    expect(exportFlowbook({
      fs, db: exec, dbPath, filesRoot, nowIso: NOW, requestId: "req-backup-2", logger: log.app,
      imageCompressor: { compress: (bytes) => bytes },
    }).ok).toBe(false);
    store.close();
    opened.splice(0);
    fs.writeBytes(path.join(dir, "pack.dat"), packed.value.bytes);
    fs.writeBytes(path.join(dir, "pack"), packed.value.bytes);
    const snapshotDir = path.join(dir, "snaps");
    const restore = (packagePath: string, requestId: string, onBeforeReplace?: () => void, now = () => new Date(NOW)) =>
      restoreFlowbook({
        fs, packagePath, dbPath, filesRoot, snapshotDir, now, prepareDatabase: prepare,
        onBeforeReplace, logger: log.app, requestId,
      });
    expect(restore(path.join(dir, "pack.dat"), "req-dat").ok).toBe(true);
    expect(restore(path.join(dir, "pack"), "req-nosuffix").ok).toBe(true);
    const intact = fs.readBytes(dbPath);
    fs.writeBytes(path.join(dir, "bad.flowbook"), encodeText("not-a-zip"));
    const fake = restore(path.join(dir, "bad.flowbook"), "req-fake");
    expect(fake.ok).toBe(false);
    if (!fake.ok) {
      expect(fake.error.message).toContain("魔数");
    }
    fs.writeBytes(path.join(dir, "damaged.dat"), Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]));
    const damaged = restore(path.join(dir, "damaged.dat"), "req-damaged");
    expect(damaged.ok).toBe(false);
    if (!damaged.ok) {
      expect(damaged.error.message.length).toBeGreaterThan(0);
    }
    fs.writeBytes(path.join(dir, "escape.zip"), packZip({
      "../evil.txt": encodeText("pwned"),
      "manifest.json": encodeText(JSON.stringify({
        kind: "flowbook", schemaVersion: 1, exportedAt: NOW, entriesCount: 1, referencedAttachments: [],
      })),
      "ledger.db": intact ?? new Uint8Array(),
    }));
    const escaped = restore(path.join(dir, "escape.zip"), "req-escape");
    expect(escaped.ok).toBe(false);
    if (!escaped.ok) {
      expect(escaped.error.message.length).toBeGreaterThan(0);
    }
    expect(fs.exists(path.join(dir, "evil.txt"))).toBe(false);
    expect(fs.readBytes(dbPath)).toEqual(intact);
    const exec2 = openNodeSqlExecutor(dbPath);
    const store2 = openSqliteLedgerStore(exec2);
    expect(store2.createAccount(who, draft("marker", "ws-p")).ok).toBe(true);
    store2.close();
    const mutated = fs.readBytes(dbPath);
    const walBytes = Uint8Array.from([9, 9, 9]);
    fs.writeBytes(`${dbPath}-wal`, walBytes);
    const rolled = restore(path.join(dir, "pack.dat"), "req-rollback", () => {
      throw new Error("disk");
    });
    expect(rolled.ok).toBe(false);
    if (!rolled.ok) {
      expect(rolled.error.message).toContain("回滚");
    }
    expect(fs.readBytes(dbPath)).toEqual(mutated);
    expect(fs.readBytes(`${dbPath}-wal`)).toEqual(walBytes);
    expect(ids(dbPath)).toContain("marker");
    let tick = Date.parse("2026-12-24T03:00:00.000Z");
    for (let index = 0; index < 6; index += 1) {
      const restored = restore(path.join(dir, "pack"), `req-snap-${index}`, undefined, () => new Date(tick));
      tick += 1;
      expect(restored.ok).toBe(true);
    }
    const snaps = fs.list(snapshotDir).filter((name) => name.startsWith("before-restore-") && name.endsWith(".db"));
    expect(snaps).toHaveLength(5);
    expect(ids(dbPath)).not.toContain("marker");
    expect(ids(dbPath)).toContain("wallet");
    const leftover = fs.list(snapshotDir).filter((name) => name.startsWith("restore-tmp"));
    expect(leftover).toEqual([]);
  });

  it("imports a flowclaim into the company pending queue", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "flowbook-claim-"));
    dirs.push(dir);
    const dbPath = path.join(dir, "ledger.db");
    const filesRoot = path.join(dir, "files");
    const fs = nodeFileSystem();
    const store = openSqliteLedgerStore(openNodeSqlExecutor(dbPath));
    opened.push(store);
    const who = actor();
    const log = logger();
    const ctx: CommandContext = { actor: who, requestId: "req-claim", logger: log.app, nowIso: NOW };
    expect(store.createWorkspace(who, {
      id: "ws-c", type: "company", name: "公司", baseCurrency: "CNY",
      themeKey: null, defaultAccountId: null, createdAt: NOW, archivedAt: null,
    }).ok).toBe(true);
    expect(store.createAccount(who, draft("co-spend", "ws-c")).ok).toBe(true);
    expect(store.createAccount(who, draft("co-cash", "ws-c")).ok).toBe(true);
    const bill: FlowclaimBill = {
      id: "claim-1", txDate: "2026-12-24", description: "出租车哨兵", amountMinor: 1800, currency: "CNY",
      debitAccountId: "co-spend", creditAccountId: "co-cash", attachmentRelPaths: ["claims/taxi.jpg"],
    };
    fs.writeBytes(path.join(filesRoot, "claims", "taxi.jpg"), encodeText("taxi-bytes"));
    const packed = exportFlowclaim({ fs, filesRoot, bills: [bill], nowIso: NOW, requestId: "req-claim", logger: log.app });
    expect(packed.ok).toBe(true);
    if (!packed.ok) {
      return;
    }
    expect(packed.value[0]).toBe(0x50);
    const imported = importFlowclaim({
      store, ctx, fs, packageBytes: packed.value, filesRoot: path.join(dir, "company-files"), workspaceId: "ws-c",
    });
    expect(imported.ok && imported.value).toBe(1);
    const entries = store.listEntries(who, "ws-c");
    expect(entries.ok).toBe(true);
    if (!entries.ok) {
      return;
    }
    expect(entries.value).toHaveLength(1);
    expect(entries.value[0]?.approvalStatus).toBe("pending");
    expect(entries.value.some((entry) => entry.approvalStatus === "posted")).toBe(false);
    expect(fs.readBytes(path.join(dir, "company-files", "claims", "taxi.jpg"))).toEqual(encodeText("taxi-bytes"));
    const text = log.lines.join("\n");
    expect(text).toContain("kind=flowclaim");
    expect(text).toContain("backup_exported");
    expect(text).toContain("backup_restored");
    expect(text).not.toContain("出租车哨兵");
    expect(text).not.toContain("1800");
  });

  it("rejects a personal book and a manifest attachment that is not in the zip", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "flowbook-claim-guard-"));
    dirs.push(dir);
    const dbPath = path.join(dir, "ledger.db");
    const fs = nodeFileSystem();
    const store = openSqliteLedgerStore(openNodeSqlExecutor(dbPath));
    opened.push(store);
    const who = actor();
    const log = logger();
    const ctx: CommandContext = { actor: who, requestId: "req-personal", logger: log.app, nowIso: NOW };
    const blank = {
      themeKey: null, defaultAccountId: null, createdAt: NOW, archivedAt: null, baseCurrency: "CNY" as const,
    };
    expect(store.createWorkspace(who, { id: "ws-p", type: "personal", name: "个人", ...blank }).ok).toBe(true);
    expect(store.createWorkspace(who, { id: "ws-c", type: "company", name: "公司", ...blank }).ok).toBe(true);
    expect(store.createAccount(who, draft("spend", "ws-p")).ok).toBe(true);
    expect(store.createAccount(who, draft("cash", "ws-p")).ok).toBe(true);
    expect(store.createAccount(who, draft("co-spend", "ws-c")).ok).toBe(true);
    expect(store.createAccount(who, draft("co-cash", "ws-c")).ok).toBe(true);
    const bill = (id: string, debit: string, credit: string): FlowclaimBill => ({
      id, txDate: "2026-12-24", description: "note", amountMinor: 100, currency: "CNY",
      debitAccountId: debit, creditAccountId: credit, attachmentRelPaths: ["claims/a.jpg"],
    });
    const manifest = (paths: readonly string[]) => encodeText(JSON.stringify({
      kind: "flowclaim", schemaVersion: 1, exportedAt: NOW, entriesCount: 1, referencedAttachments: paths,
    }));
    const personal = importFlowclaim({
      store, ctx, fs, filesRoot: path.join(dir, "personal"), workspaceId: "ws-p",
      packageBytes: packZip({
        "claims.json": encodeText(JSON.stringify({ bills: [bill("claim-p", "spend", "cash")] })),
        "manifest.json": manifest(["claims/a.jpg"]),
        "claims/a.jpg": encodeText("a"),
      }),
    });
    expect(personal.ok).toBe(false);
    if (!personal.ok) {
      expect(personal.error.message).toContain("公司账本");
    }
    expect(log.lines.join("\n")).toContain("workspace_not_company");
    const personalRows = store.listEntries(who, "ws-p");
    expect(personalRows.ok && personalRows.value).toHaveLength(0);
    const gap = importFlowclaim({
      store, ctx: { ...ctx, requestId: "req-gap" }, fs, filesRoot: path.join(dir, "gap"), workspaceId: "ws-c",
      packageBytes: packZip({
        "claims.json": encodeText(JSON.stringify({ bills: [bill("claim-c", "co-spend", "co-cash")] })),
        "manifest.json": manifest(["claims/a.jpg", "claims/missing.jpg"]),
        "claims/a.jpg": encodeText("a"),
      }),
    });
    expect(gap.ok).toBe(false);
    const companyRows = store.listEntries(who, "ws-c");
    expect(companyRows.ok && companyRows.value).toHaveLength(0);
  });

  it("preserves device lock preferences after exit between atomic renames", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "flowbook-rename-"));
    dirs.push(dir);
    const fs = nodeFileSystem();
    const file = path.join(dir, "preferences.json");
    const log = {logger:logger().app,requestId:"rename"};
    const original={biometricLock:true, privacyHidden:true};
    await writePreferences(fs,file,original);
    fs.rename(file,file+".replacing");
    fs.writeBytes(file+".tmp", encodeText("{"));
    expect(await readPreferences(fs,file,log)).toEqual(original);
    expect(fs.exists(file)).toBe(true);
    fs.writeBytes(file+".replacing",encodeText("{}"));
    expect(await readPreferences(fs,file,log)).toEqual(original);
    expect(fs.exists(file+".replacing")).toBe(false);
  });

  it("writes sidecar json atomically, quarantines corrupt files, and trims sessions", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "flowbook-sidecar-"));
    dirs.push(dir);
    const fs: FileSystemPort = nodeFileSystem();
    const log = logger();
    const pref = path.join(dir, "preferences.json");
    const sessions = path.join(dir, "sessions.json");
    const side = { logger: log.app, requestId: "req-sidecar" };
    await writePreferences(fs, pref, { n: 1 });
    await writePreferences(fs, pref, { n: 2 });
    expect(await readPreferences(fs, pref, side)).toEqual({ n: 2 });
    expect(fs.exists(`${pref}.tmp`)).toBe(false);
    fs.writeBytes(pref, encodeText("{"));
    expect(await readPreferences(fs, pref, side)).toEqual({});
    expect(fs.exists(`${pref}.bad`)).toBe(true);
    expect(fs.exists(pref)).toBe(false);
    expect(log.lines.join("\n")).toContain("sidecar_json_unreadable");
    expect(log.lines.join("\n")).toContain("req-sidecar");
    await writeSessions(fs, sessions, {
      sessions: Array.from({ length: 31 }, (_, index) => ({
        id: `s${index}`,
        turns: Array.from({ length: 61 }, (_, turn) => ({ role: "user", text: `t${turn}` })),
      })),
    });
    const stored = await readSessions(fs, sessions, side);
    expect(stored.sessions).toHaveLength(30);
    expect(stored.sessions[0]?.id).toBe("s1");
    expect(stored.sessions[29]?.id).toBe("s30");
    expect(stored.sessions[0]?.turns).toHaveLength(60);
    expect(stored.sessions[0]?.turns[0]?.text).toBe("t1");
  });
});
