import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { fenceTestFiles, testGateway, testSecrets } from "../src/composition/testSpacePorts";
import { initializeTestData, openTestDataService } from "../src/adapters/sqlite/testData";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";
import { openSqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { nodeFileSystem } from "./nodeFileSystem";
import { createAppController } from "../src/composition/appController";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import type { ActorContext } from "@flowbook/core";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-s144-"));
  dirs.push(dir);
  const proof = ["formal.db", "external.pdf"].map(name => path.join(dir, name));
  for (const file of proof) writeFileSync(file, 'Synthetic sentinel '+file);
  const hash = () => proof.map(file => createHash("sha256").update(readFileSync(file)).digest("hex"));
  const db = openNodeSqlExecutor(path.join(dir, "test.db"));
  const store = openSqliteLedgerStore(db);
  const actor: ActorContext = { userId:"test", role:"owner", authorizedWorkspaceIds:[] };
  let n=0;
  const logger = { info() {}, warn() {}, error() {} };
  const deps = { store, actor, logger, now: () => "2026-12-27T08:00:00.000Z",
    requestId: () => "r"+(++n), entryId: () => "e"+(++n), chat:createChatWorkspaceStore(), gateway:null, fx:null };
  const controller=createAppController(deps);
  const boot=controller.completeColdStart({personalName:"Test",companyName:null,baseCurrency:"CNY",presetCodes:[]});
  if(!boot.ok) throw new Error(boot.message);
  const cash=controller.createAccountFromPicker({name:"Test cash",currency:"CNY",last4:"",groupKind:"liquid",
    includeInNetWorth:true,openingBalanceText:"123.00",presetCode:null});
  if(!cash.ok) throw new Error(cash.message);
  initializeTestData(db);
  const root=path.join(dir,"files");
  mkdirSync(root);
  const port={...nodeFileSystem(), removeDirectory: (file:string) => rmSync(file,{recursive:true,force:true})};
  const service=openTestDataService(db, deps, root, port);
  return {db, store, actor, deps, root, port, service, hash, book:boot.personalId};
}

it("rotates business files and preserves accounts and external paths after interruption", () => {
  const f=fixture();
  try {
    const before=f.hash();
    const batch=f.service.generate(f.book,100);
    expect(batch.ok).toBe(true);
    const active=f.service.filesRoot;
    mkdirSync(active,{recursive:true});
    writeFileSync(path.join(active,"test-paper.pdf"),"Synthetic evidence");
    f.db.runSync(`INSERT INTO attachments (id,entry_id,workspace_id,rel_path,doc_type,verified)
      SELECT 'synthetic-link',id,workspace_id,'../../external.pdf','receipt',0 FROM journal_entries LIMIT 1`);
    const preview=f.service.previewReset();
    expect(preview).toMatchObject({entries:100, attachments:1});
    const broken=openTestDataService(f.db,f.deps,f.root,{...f.port,removeDirectory() { throw new Error("interrupted"); }});
    expect(broken.confirmReset(broken.previewReset().token).ok).toBe(true);
    expect(f.port.exists(active)).toBe(true);
    const reopened=openTestDataService(f.db,f.deps,f.root,f.port);
    expect(reopened.filesRoot).not.toBe(active);
    expect(f.port.exists(active)).toBe(false);
    expect(f.store.listEntries(f.actor,f.book)).toEqual({ok:true,value:[]});
    const accounts=f.store.listAccounts(f.actor,f.book);
    expect(accounts.ok && accounts.value.some(account=>account.openingBalanceMinor===12300)).toBe(true);
    expect(f.hash()).toEqual(before);
  } finally {f.store.close();}
});

it("only undoes the selected batch and rejects locked or linked entries", () => {
  const f=fixture();
  try {
    const first=f.service.generate(f.book,100);
    const second=f.service.generate(f.book,1000);
    if (!first.ok || !second.ok) throw new Error("batch generation failed");
    const preview=f.service.previewUndo(first.id);
    expect(preview.ok).toBe(true);
    if(!preview.ok) throw new Error(preview.message);
    expect(f.service.confirmUndo(preview.token).ok).toBe(true);
    expect(f.service.listBatches().map(item=>item.id)).toEqual([second.id]);
    const item=f.service.previewUndo(second.id);
    if(!item.ok) throw new Error(item.message);
    f.db.runSync("INSERT INTO period_locks(workspace_id,accrual_period,locked_at) VALUES (?, ?, ?)", f.book,"2026-12","2026-12-27");
    expect(f.service.confirmUndo(item.token).ok).toBe(false);
    expect(f.service.previewReset().entries).toBe(1000);
    f.db.runSync("DELETE FROM period_locks WHERE workspace_id = ?",f.book);
    f.db.runSync("UPDATE journal_entries SET linked_entry_id = ? WHERE id = ?", second.id+"-1", second.id+"-2");
    expect(f.service.previewUndo(second.id)).toMatchObject({ok:false});
  } finally {f.store.close();}
});

it("exercises all four dataset sizes, balance and transactional interruption", () => {
  const f=fixture();
  try {
    f.db.execSync(`CREATE TRIGGER interrupt_import BEFORE INSERT ON journal_entries
      WHEN NEW.description = '合成样本 25' BEGIN SELECT RAISE(ABORT, 'interrupted'); END`);
    expect(f.service.generate(f.book,100).ok).toBe(false);
    expect(f.service.previewReset().entries).toBe(0);
    expect(f.service.listBatches()).toHaveLength(0);
    f.db.execSync("DROP TRIGGER interrupt_import");
    for (const size of [100,1000,5000,10000]) {
      const start=performance.now();
      const batch=f.service.generate(f.book,size);
      const generated=performance.now();
      if (!batch.ok) throw new Error(batch.message);
      const row=f.db.getFirstSync("SELECT COUNT(*) AS rows, SUM(CASE direction WHEN 'debit' THEN amount_minor ELSE -amount_minor END) AS balance FROM journal_lines");
      expect(row).toMatchObject({rows:size*2,balance:0});
      const preview=f.service.previewUndo(batch.id);
      const inspected=performance.now();
      if (!preview.ok) throw new Error(preview.message);
      expect(f.service.confirmUndo(preview.token).ok).toBe(true);
      const finished=performance.now();
      const metric = {size,generateMs:Math.round(generated-start),previewMs:Math.round(inspected-generated),
        undoMs:Math.round(finished-inspected)};
      if (process.env.FLOWBOOK_TEST_TIMINGS === "1") process.stdout.write(JSON.stringify(metric) + "\n");
      expect(f.service.previewReset().entries).toBe(0);
    }
  } finally {f.store.close();}
}, 30000);

it("rejects an old preview and rolls back a reset interrupted before commit", () => {
  const f=fixture();
  try {
    const initial=f.service.previewReset();
    expect(f.service.generate(f.book,100).ok).toBe(true);
    expect(f.service.confirmReset(initial.token).ok).toBe(false);
    const current=f.service.previewReset();
    f.db.execSync(`CREATE TRIGGER interrupt_reset BEFORE UPDATE ON test_space_epoch
      BEGIN SELECT RAISE(ABORT, 'interrupted'); END`);
    expect(f.service.confirmReset(current.token).ok).toBe(false);
    expect(f.service.previewReset()).toMatchObject({entries:100,batches:1});
    expect(f.service.active()).toBe(true);
  } finally {f.store.close();}
});

it("fences sidecar paths after rotation and only uses local gateway and no keys", async () => {
  const f=fixture();
  try {
    const sandbox=f.service.filesRoot.replaceAll("\\","/");
    const fs=fenceTestFiles(f.port, sandbox, f.service.active);
    expect(()=>fs.writeBytes(sandbox+"/../formal.db",new Uint8Array([1]))).toThrow("TestSpacePathRejected");
    expect(()=>fs.readBytes("external.pdf")).toThrow("TestSpacePathRejected");
    fs.writeBytes(sandbox+"/draft.json",new Uint8Array([1]));
    expect(f.service.confirmReset(f.service.previewReset().token).ok).toBe(true);
    expect(()=>fs.writeBytes(sandbox+"/old-callback.json",new Uint8Array([1]))).toThrow("TestSpaceExpired");
    expect(await testSecrets.getSecret("synthetic")).toBeNull();
    expect((await testGateway.testModelConnection({requestId:"test-probe",role:"chat",baseUrl:"https://example.invalid",model:"unused",apiKey:"fixture"})).ok).toBe(false);
  } finally {f.store.close();}
});

it("reports a committed reset independently from directory enumeration failure", () => {
  const f=fixture();
  try {
    expect(f.service.generate(f.book,100).ok).toBe(true);
    const unavailable={...f.port,list(){throw new Error("disk unavailable");}};
    const blocked=openTestDataService(f.db,f.deps,f.root,unavailable);
    expect(blocked.cleanupPending).toBe(true);
    expect(blocked.confirmReset(blocked.previewReset().token)).toMatchObject({ok:true,cleanupPending:true});
    const recovered=openTestDataService(f.db,f.deps,f.root,f.port);
    expect(recovered.cleanupPending).toBe(false);
    expect(recovered.previewReset().entries).toBe(0);
  } finally {f.store.close();}
});

it("keeps sample generation bounded in SQLite calls for Android", () => {
  const f=fixture();
  try {
    const calls=vi.spyOn(f.db,"runSync");
    expect(f.service.generate(f.book,100).ok).toBe(true);
    expect(calls.mock.calls.length).toBeLessThan(25);
  } finally {f.store.close();}
});

it("counts and clears local alarms in the test database without changing formal or external paths", () => {
  const f = fixture();
  try {
    const before = f.hash();
    f.db.runSync("INSERT INTO local_reminders VALUES ('test-reminder',?,'Synthetic reminder','2026-12-27','15:00',100,100,1,'planned','loan')", f.book);
    const preview = f.service.previewReset();
    expect(preview.reminders).toBe(1);
    expect(f.service.confirmReset(preview.token).ok).toBe(true);
    expect(f.db.getAllSync("SELECT id FROM local_reminders")).toEqual([]);
    expect(f.hash()).toEqual(before);
  } finally { f.store.close(); }
});
