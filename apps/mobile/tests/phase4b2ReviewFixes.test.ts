import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  REASON,
  domainError,
  err,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type SecretStorePort,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { packZip, unpackZip } from "../src/adapters/backup/zipArchive";
import { RollingFileLogger } from "../src/adapters/logging/rollingFileLogger";
import { loadAiConfig } from "../src/adapters/secrets/aiConfigStore";
import { joinPath } from "../src/adapters/storage/pathJoin";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController } from "../src/composition/appController";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const SENTINEL = "fixture-sentinel-key-value";
const gateway: AiGatewayPort = {
  async streamChat() {
    return err(domainError(REASON.gatewayFailed, "离线"));
  },
  async extractVision() {
    return err(domainError(REASON.gatewayFailed, "离线"));
  },
  async testModelConnection() {
    return err(domainError(REASON.gatewayFailed, "network"));
  },
};

interface Live { store: SqliteLedgerStore; db: SqlExecutor }
interface Env {
  readonly dir: string;
  readonly fs: FileSystemPort;
  readonly filesRoot: string;
  readonly actor: ActorContext;
  readonly controller: AppController;
  readonly secrets: SecretStorePort;
  readonly live: Live;
}
const opened: Env[] = [];

function mustOk<T extends { ok: boolean }>(value: T): asserts value is T & { ok: true } {
  if (!value.ok) {
    throw new Error("message" in value && typeof value.message === "string" ? value.message : "失败");
  }
}

function journalCount(db: SqlExecutor): number {
  const row = db.getFirstSync("SELECT COUNT(*) AS n FROM journal_entries");
  const value = typeof row === "object" && row !== null && "n" in row ? row.n : null;
  if (typeof value === "number" || typeof value === "bigint") {
    return Number(value);
  }
  throw new Error("分录计数失败");
}

function memorySecrets(): SecretStorePort {
  const map = new Map<string, string>();
  return {
    async getSecret(key) { return map.get(key) ?? null; },
    async setSecret(key, value) { map.set(key, value); },
    async deleteSecret(key) { map.delete(key); },
  };
}

function logging(fs: FileSystemPort, logsDir: string): AppLogger {
  const file = new RollingFileLogger({ fs, logsDir, now: () => new Date(NOW) });
  return {
    info: (event, requestId, module, fields) => file.info(event, requestId, module, fields),
    warn: (event, requestId, module, fields) => file.warn(event, requestId, module, fields),
    error: (event, requestId, module, fields) => file.error(event, requestId, module, fields),
  };
}

function openEnv(): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-4b2-fix-"));
  const dbPath = path.join(dir, "ledger.db");
  const filesRoot = path.join(dir, "files");
  const fs = nodeFileSystem();
  const db = openNodeSqlExecutor(dbPath);
  const live: Live = { store: openSqliteLedgerStore(db), db };
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const secrets = memorySecrets();
  let seq = 0;
  const controller = createAppController({
    store: live.store,
    logger: logging(fs, path.join(dir, "logs")),
    gateway: null,
    fx: null,
    chat: createChatWorkspaceStore(),
    actor,
    now: () => NOW,
    requestId: () => `req_${++seq}`,
    entryId: () => `id_${++seq}`,
    device: {
      fs, db, dbPath, filesRoot, secrets, openGateway: () => gateway,
      openAt: (target) => {
        const nextDb = openNodeSqlExecutor(target);
        try {
          const store = openSqliteLedgerStore(nextDb);
          if (target === dbPath) {
            live.store = store;
            live.db = nextDb;
          }
          return { store, db: nextDb, close: () => store.close() };
        } catch (error) {
          nextDb.closeSync();
          throw error;
        }
      },
    },
  });
  const env = { dir, fs, filesRoot, actor, controller, secrets, live };
  opened.push(env);
  return env;
}

function boot(): Env {
  const env = openEnv();
  const started = env.controller.completeColdStart({
    personalName: "个人日常", baseCurrency: "CNY", companyName: "公司日常", presetCodes: ["wechat-balance"],
  });
  mustOk(started);
  return env;
}

afterEach(() => {
  for (const env of opened) {
    env.live.store.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 4b2 review fixes", () => {
  it("keeps stored api keys when a later model save sends empty key fields", async () => {
    const env = boot();
    mustOk(await env.controller.saveDualModel({
      chatBaseUrl: "https://example.invalid/v1", chatModel: "fixture", chatApiKey: SENTINEL,
      visionBaseUrl: "https://example.invalid/v1", visionModel: "fixture", visionApiKey: SENTINEL,
    }));
    const saved = await env.controller.saveDualModel({
      chatBaseUrl: "https://example.invalid/v1", chatModel: "fixture-next", chatApiKey: "",
      visionBaseUrl: "https://example.invalid/v1", visionModel: "fixture", visionApiKey: "",
    });
    mustOk(saved);
    expect(saved.chatConfigured).toBe(true);
    expect(saved.visionConfigured).toBe(true);
    const loaded = await loadAiConfig(env.secrets);
    if (!loaded.ok || loaded.value === null) {
      throw new Error("密钥没有读回");
    }
    expect(loaded.value.chat.apiKey).toBe(SENTINEL);
    expect(loaded.value.vision.apiKey).toBe(SENTINEL);
    expect(loaded.value.chat.model).toBe("fixture-next");
    expect(env.controller.aiAvailable()).toBe(true);
  });

  it("rejects a header-only corrupt ledger and deletes the temp pack", () => {
    const env = boot();
    const beforeNames = env.controller.accountChoices().map((item) => item.name);
    const beforeJournal = journalCount(env.live.db);
    const packed = env.controller.exportBackup();
    mustOk(packed);
    const unpacked = unpackZip(packed.bytes);
    if (!unpacked.ok) {
      throw new Error(unpacked.error.message);
    }
    const header = new TextEncoder().encode("SQLite format 3");
    const junk = new Uint8Array(64);
    junk.set(header, 0);
    junk.fill(0xff, header.length);
    const corrupt = packZip({ ...unpacked.value, "ledger.db": junk });
    const restored = env.controller.restoreBackup(corrupt);
    expect(restored.ok).toBe(false);
    if (restored.ok) {
      throw new Error("损坏账本不应恢复");
    }
    expect(restored.message).toContain("无法打开");
    expect(restored.message).toContain("现有账本没有改动");
    expect(env.controller.accountChoices().map((item) => item.name)).toEqual(beforeNames);
    expect(journalCount(env.live.db)).toBe(beforeJournal);
    expect(env.fs.exists(joinPath(env.filesRoot, "restore-pack.flowbook"))).toBe(false);
    expect(env.fs.list(env.filesRoot)).not.toContain("restore-pack.flowbook");
  });

  it("posts a transferred draft on the company book without a hand-picked category", () => {
    const env = boot();
    const personal = env.controller.accountChoices();
    const pay = personal.find((item) => item.includeInNetWorth);
    const cat = personal.find((item) => item.name === "日常支出");
    const company = env.controller.otherWorkspaces().find((item) => item.type === "company");
    if (pay === undefined || cat === undefined || company === undefined) {
      throw new Error("个人账户或公司账本不齐");
    }
    mustOk(env.controller.stageDraftCards([{
      id: "c-cross", title: "跨账本午餐", amountMinor: 2000, workspaceType: "personal",
      paymentAccountId: pay.id, categoryAccountId: cat.id,
    }]));
    mustOk(env.controller.transferCardToWorkspace("c-cross", "company"));
    expect(env.controller.suggestion("c-cross")).toMatchObject({ paymentAccountId: "", categoryAccountId: "" });
    mustOk(env.controller.requestSwitch(company.id));
    expect(env.controller.confirmSwitch().ok).toBe(true);
    const companyPay = env.controller.createAccountFromPicker({
      name: "公司现金", last4: "", currency: "CNY", groupKind: "liquid", openingBalanceText: "0.00", includeInNetWorth: true, presetCode: null,
    });
    mustOk(companyPay);
    const posted = env.controller.confirmBatchCards(["c-cross"], { paymentAccountId: companyPay.accountId });
    expect(posted.posted).toBe(true);
    expect(env.controller.pendingDrafts()).toEqual([]);
    const entries = env.live.store.listEntries(env.actor, company.id);
    if (!entries.ok) {
      throw new Error(entries.error.message);
    }
    expect(entries.value.some((item) => item.description === "跨账本午餐")).toBe(true);
  });

  it("opens EUR, GBP, and SGD accounts and shows them on the assets page", async () => {
    const env = boot();
    for (const coin of ["EUR", "GBP", "SGD"] as const) {
      mustOk(env.controller.createAccountFromPicker({
        name: `${coin} 账户`, last4: "1001", currency: coin, groupKind: "liquid", openingBalanceText: "3.00", includeInNetWorth: true, presetCode: null,
      }));
    }
    const assets = await env.controller.assets();
    mustOk(assets);
    const cards = assets.groups.flatMap((group) => group.accounts);
    for (const coin of ["EUR", "GBP", "SGD"] as const) {
      expect(cards.find((item) => item.name === `${coin} 账户`)).toMatchObject({ currency: coin, tail: `尾号 1001 · ${coin}` });
    }
  });
});

describe("正式空间清理", () => {
  it("需要最新预览、准确确认且不能重放", () => {
    const {controller:c,live}=boot();
    const a=c.previewMainReset();
    if(!a.ok) throw Error(a.message);
    expect(c.confirmMainReset(a.token,"no").ok).toBe(false);
    expect(c.confirmMainReset(a.token,"RESET").ok).toBe(false);
    const b=c.previewMainReset();
    if(!b.ok) throw Error(b.message);
    live.db.execSync("UPDATE workspaces SET name=name");
    expect(c.confirmMainReset(b.token,"RESET").ok).toBe(false);
    expect(c.workspaceCount()).toBe(2);
  });
  it("清空个人与公司、隔离聊天、保留密钥，空账本可恢复", async () => {
    const {controller:c,fs,filesRoot,secrets,live}=boot();
    const chat=joinPath(filesRoot,"chats/chat-sessions-book.json");
    fs.mkdir(joinPath(filesRoot,"chats"));
    fs.writeBytes(chat,new Uint8Array([1,2]));
    await secrets.setSecret("fixture","sample");
    const a=c.previewMainReset();
    if(!a.ok) throw Error(a.message);
    expect(c.recoverMainReset().ok).toBe(false);
    mustOk(c.confirmMainReset(a.token,"RESET"));
    expect(c.workspaceCount()).toBe(0);
    expect(fs.exists(chat)).toBe(false);
    expect(await secrets.getSecret("fixture")).toBe("sample");
    expect(live.db.getFirstSync("SELECT COUNT(*) n FROM accounts")).toMatchObject({n:0});
    expect(c.confirmMainReset(a.token,"RESET").ok).toBe(false);
    mustOk(c.recoverMainReset());
    expect(c.workspaceCount()).toBe(2);
    expect(fs.exists(chat)).toBe(true);
    expect(c.recoverMainReset().ok).toBe(false);
  });
  it("备份不可写时保留所有账本",()=>{
    const {controller:c,fs}=boot();
    const a=c.previewMainReset();
    if(!a.ok) throw Error(a.message);
    const write=fs.writeBytes;
    fs.writeBytes=(path,bytes)=>{ if(path.endsWith("ledger.flowbook")) throw Error("full"); write(path,bytes); };
    expect(c.confirmMainReset(a.token,"RESET").ok).toBe(false);
    expect(c.workspaceCount()).toBe(2);
  });
});

it("磁盘满时日志失败由 flush 报告，未写入快照不得清空",async()=>{
  const {controller:c,fs,dir}=boot();
  const logger=new RollingFileLogger({fs,logsDir:path.join(dir,"logs"),now:()=>new Date(NOW)});
  const a=c.previewMainReset();
  if(!a.ok) throw Error(a.message);
  fs.writeBytes=()=>{throw Error("full");};
  expect(c.confirmMainReset(a.token,"RESET").ok).toBe(false);
  expect(c.workspaceCount()).toBe(2);
  logger.warn("main_reset_failed","test","mobile.settings",{reason_code:"reset_blocked"});
  await expect(logger.flush()).rejects.toThrow("full");
});

it("损坏的 SQLite 镜像即使打包成功也不能清空",()=>{
  const {controller:c,live}=boot();
  live.db.serializeSync=()=>new Uint8Array(2048).fill(1);
  const a=c.previewMainReset();
  if(!a.ok) throw Error(a.message);
  expect(c.confirmMainReset(a.token,"RESET").ok).toBe(false);
  expect(c.workspaceCount()).toBe(2);
});

it("rejects blank and newer ledgers before replacing the current workspace", () => {
  const {controller:c}=boot();
  const packed=c.exportBackup();
  mustOk(packed);
  const zip=unpackZip(packed.bytes);
  mustOk(zip);
  const future=zip.value["ledger.db"]!.slice();
  new DataView(future.buffer,future.byteOffset).setUint32(60,999);
  for(const bytes of [new Uint8Array(0),future]){
    expect(c.restoreBackup(packZip({...zip.value,"ledger.db":bytes})).ok).toBe(false);
    expect(c.workspaceCount()).toBe(2);
  }
});

it("expires in-flight local reminder requests across a same-ID restore", async () => {
  const {controller:c,live}=boot();
  const packed=c.exportBackup();
  mustOk(packed);
  const pending=c.sendMessage("提醒我明天早上9点核对账单");
  mustOk(c.restoreBackup(packed.bytes));
  await pending;
  expect(live.db.getFirstSync("SELECT COUNT(*) n FROM local_reminders")).toMatchObject({n:0});
});

it.each(["base_amount_minor=0","base_amount_minor=1500.5","amount_minor=1000 WHERE direction='credit'"])(
  "rejects invalid journal units before restoring %s", clause => {
    const {controller:c,dir,fs,live}=boot();
    expect(c.postManual({amountMinor:1500,description:"QA",txDate:"2026-12-10"}).posted).toBe(true);
    const packed=c.exportBackup();
    mustOk(packed);
    const zip=unpackZip(packed.bytes);
    mustOk(zip);
    const scratch=path.join(dir,"scratch.db");
    fs.writeBytes(scratch,zip.value["ledger.db"]!);
    const db=openNodeSqlExecutor(scratch);
    try { db.execSync("UPDATE journal_lines SET "+clause); } finally { db.closeSync(); }
    const corrupt=packZip({...zip.value,"ledger.db":fs.readBytes(scratch)!});
    expect(c.restoreBackup(corrupt).ok).toBe(false);
    expect(live.db.getAllSync("SELECT amount_minor FROM journal_lines")).toEqual([{amount_minor:1500},{amount_minor:1500}]);
  },
);

it("an imported preference cannot disable local privacy or change device authentication",()=>{
  const {controller:c,fs,filesRoot}=boot();
  const file=joinPath(filesRoot,"preferences.json");
  const save=(lock:boolean)=>fs.writeBytes(file,new TextEncoder().encode(JSON.stringify({
    biometricLock:lock, privacyHidden:lock, fontPreference:"system_inter",
  })));
  for(const lock of [true,false]){
    save(!lock);
    const backup=c.exportBackup();
    mustOk(backup);
    save(lock);
    c.setPrivacyHidden(false);
    mustOk(c.restoreBackup(backup.bytes));
    expect(c.privacyHidden()).toBe(true);
    const prefs=JSON.parse(new TextDecoder().decode(fs.readBytes(file)!)) as Record<string,unknown>;
    expect(prefs.biometricLock).toBe(lock);
    expect(prefs.privacyHidden).toBe(true);
  }
});
