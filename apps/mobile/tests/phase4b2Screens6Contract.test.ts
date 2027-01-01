import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  REASON,
  calculateHistoricalActivity,
  domainError,
  err,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type LogFields,
  type SecretStorePort,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { RollingFileLogger } from "../src/adapters/logging/rollingFileLogger";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController } from "../src/composition/appController";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const SENTINEL = "fixture-sentinel-key-value";
const CSV = [
  "交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号",
  "2026-12-24 10:00:00,商户消费,商户哨兵,午餐,支出,20.00,支付成功,WX100",
  "2026-12-24 10:00:01,商户消费,商户哨兵,午餐,支出,20.00,支付成功,WX100",
  "2026-12-24 11:00:00,零钱充值,零钱,充值,/,50.00,支付成功,WX201",
].join("\n");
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
  readonly events: { event: string; fields?: LogFields }[];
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

function logging(fs: FileSystemPort, logsDir: string, events: Env["events"]): AppLogger & { exportMergedLogs(id: string): Promise<string> } {
  const file = new RollingFileLogger({ fs, logsDir, now: () => new Date(NOW) });
  const call = (level: "info" | "warn" | "error") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      events.push(fields === undefined ? { event } : { event, fields });
      file[level](event, requestId, module, fields);
    };
  return { info: call("info"), warn: call("warn"), error: call("error"), exportMergedLogs: (id) => file.exportMergedLogs(id) };
}

function openEnv(): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-4b2-"));
  const dbPath = path.join(dir, "ledger.db");
  const filesRoot = path.join(dir, "files");
  const fs = nodeFileSystem();
  const db = openNodeSqlExecutor(dbPath);
  const live: Live = { store: openSqliteLedgerStore(db), db };
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const events: Env["events"] = [];
  const secrets = memorySecrets();
  let seq = 0;
  const controller = createAppController({
    store: live.store,
    logger: logging(fs, path.join(dir, "logs"), events),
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
  const env = { dir, fs, filesRoot, actor, controller, events, secrets, live };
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

function payAndCategory(controller: AppController): { pay: string; cat: string } {
  const rows = controller.accountChoices();
  const pay = rows.find((item) => item.groupKind === "liquid" && item.includeInNetWorth);
  const cat = rows.find((item) => !item.includeInNetWorth);
  if (pay === undefined || cat === undefined) {
    throw new Error("账户不齐");
  }
  return { pay: pay.id, cat: cat.id };
}

afterEach(() => {
  for (const env of opened) {
    env.live.store.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 4b2 six screens", () => {
  it("cold-starts a personal and company book, then posts and calibrates", async () => {
    const env = openEnv();
    expect(env.controller.workspaceCount()).toBe(0);
    const started = env.controller.completeColdStart({
      personalName: "个人日常", baseCurrency: "CNY", companyName: "公司日常", presetCodes: ["wechat-balance", "cmb"],
    });
    mustOk(started);
    if (started.companyId === null) {
      throw new Error("公司账本没有创建");
    }
    expect(env.actor.authorizedWorkspaceIds).toEqual(expect.arrayContaining([started.personalId, started.companyId]));
    expect(env.controller.currentWorkspace()?.id).toBe(started.personalId);
    expect(env.controller.accountChoices().find((item) => !item.includeInNetWorth)?.name).toBe("校准调整");
    expect(env.controller.accountChoices().map((item) => item.name)).toEqual(expect.arrayContaining(["校准调整", "日常支出", "日常收入", "微信零钱", "招商银行"]));
    expect(env.controller.postManual({ amountMinor: 1000, description: "早餐", txDate: "2026-12-10" }).posted).toBe(true);
    const bank = env.controller.accountChoices().find((item) => item.name === "微信零钱");
    if (bank === undefined) {
      throw new Error("没有微信零钱");
    }
    expect(env.controller.calibrateAccount({ accountId: bank.id, amountText: "10.00" }).posted).toBe(true);
    const assets = await env.controller.assets();
    mustOk(assets);
    expect(assets.groups.map((group) => group.kind)).toEqual(["liquid", "valuation", "receivable", "liability"]);
    mustOk(env.controller.requestSwitch(started.companyId));
    expect(env.controller.confirmSwitch().ok).toBe(true);
    expect(env.controller.accountChoices().filter((item) => !item.includeInNetWorth).map((item) => item.name)).toEqual(["校准调整", "日常支出", "日常收入"]);
    const accountant: ActorContext = { userId: "acct-1", role: "accountant", authorizedWorkspaceIds: [...env.actor.authorizedWorkspaceIds] };
    const visible = env.live.store.listWorkspaces(accountant);
    if (!visible.ok) {
      throw new Error(visible.error.message);
    }
    expect(visible.value.some((item) => item.type === "personal")).toBe(false);
    expect(visible.value.some((item) => item.type === "company")).toBe(true);
  });

  it("searches bank presets and rejects an illegal card tail", async () => {
    const env = boot();
    expect(env.controller.searchBanks("汇丰", "HK").some((item) => item.code === "hsbc-hk")).toBe(true);
    expect(env.controller.searchBanks("Chase", "US").some((item) => item.code === "chase")).toBe(true);
    const before = env.controller.accountChoices().length;
    const rejected = env.controller.createAccountFromPicker({
      name: "坏尾号", last4: "12a", currency: "HKD", groupKind: "liquid", openingBalanceText: "1.00", includeInNetWorth: true, presetCode: null,
    });
    expect(rejected.ok).toBe(false);
    expect(env.controller.accountChoices()).toHaveLength(before);
    mustOk(env.controller.createAccountFromPicker({
      name: "自定义港卡", last4: "8899", currency: "HKD", groupKind: "liquid", openingBalanceText: "12.50", includeInNetWorth: true, presetCode: null,
    }));
    mustOk(env.controller.createAccountFromPicker({
      name: "自定义美卡", last4: "4400", currency: "USD", groupKind: "liquid", openingBalanceText: "8.00", includeInNetWorth: true, presetCode: null,
    }));
    const assets = await env.controller.assets();
    mustOk(assets);
    const cards = assets.groups.flatMap((group) => group.accounts);
    expect(cards.find((item) => item.name === "自定义港卡")).toMatchObject({ currency: "HKD", amountMinor: 1250, tail: "尾号 8899 · HKD" });
    expect(cards.find((item) => item.name === "自定义美卡")).toMatchObject({ currency: "USD", amountMinor: 800 });
  });

  it("confirms a batch, moves a cross-book card, and plans pdf pages", () => {
    const env = boot();
    const current = env.controller.currentWorkspace()?.id;
    const pair = payAndCategory(env.controller);
    mustOk(env.controller.stageDraftCards([
      { id: "c1", title: "午餐卡", amountMinor: 2000, workspaceType: "personal", paymentAccountId: pair.pay, categoryAccountId: pair.cat },
      { id: "c2", title: "咖啡卡", amountMinor: 800, workspaceType: "personal", paymentAccountId: pair.pay, categoryAccountId: pair.cat },
      { id: "c3", title: "疑似公司", amountMinor: 500, workspaceType: "company", paymentAccountId: pair.pay, categoryAccountId: pair.cat },
    ]));
    const company = env.controller.otherWorkspaces().find((item) => item.type === "company");
    if (company === undefined) {
      throw new Error("没有公司账本");
    }
    mustOk(env.controller.transferCardToWorkspace("c3", "company"));
    expect(env.controller.currentWorkspace()?.id).toBe(current);
    expect(env.controller.pendingDrafts().some((item) => item.id === "c3")).toBe(false);
    expect(env.controller.confirmBatchCards(["c1", "c2"]).posted).toBe(true);
    expect(env.controller.pendingDrafts()).toEqual([]);
    expect(env.controller.confirmBatchCards(["c1"]).posted).toBe(false);
    mustOk(env.controller.requestSwitch(company.id));
    expect(env.controller.confirmSwitch().ok).toBe(true);
    expect(env.controller.pendingDrafts().some((item) => item.id === "c3")).toBe(true);
    const none = env.controller.planPdfPages(8, undefined, "inbox/a.pdf");
    const six = env.controller.planPdfPages(8, [1, 2, 3, 4, 5, 6], "inbox/a.pdf");
    const ends = env.controller.planPdfPages(8, [1, 8], "inbox/a.pdf");
    mustOk(none);
    mustOk(ends);
    expect(none.needsUserSelection).toBe(true);
    expect(none.suggestedPages).toEqual([1, 8]);
    expect(six.ok).toBe(false);
    expect(ends.selectedPages).toEqual([1, 8]);
    expect(ends.needsUserSelection).toBe(false);
  });

  it("exports this month and three months on both calendar channels", () => {
    const env = boot();
    const workspace = env.controller.currentWorkspace();
    const bank = env.controller.accountChoices().find((item) => item.name === "微信零钱");
    if (workspace === null || bank === undefined) {
      throw new Error("没有可导出的账本");
    }
    const rule = env.live.store.saveRecurringRule(env.actor, {
      id: "sub-1", workspaceId: workspace.id, name: "月租", ruleKind: "subscription", mode: "auto_post",
      billingCycle: "monthly", intervalDays: null, accountId: bank.id, currency: "CNY", amountMinor: 1000,
      nextRunDate: "2026-12-20", autoRenew: true, trialEndDate: null, toCancel: false, remindDaysBefore: 3,
      status: "active", lastActualAmountMinor: null,
    });
    if (!rule.ok) {
      throw new Error(rule.error.message);
    }
    const month = env.controller.exportCalendarRange(1, "gemini_prompt");
    const quarter = env.controller.exportCalendarRange(3, "ics");
    const monthIcs = env.controller.exportCalendarRange(1, "ics");
    const quarterPrompt = env.controller.exportCalendarRange(3, "gemini_prompt");
    mustOk(month);
    mustOk(quarter);
    mustOk(monthIcs);
    mustOk(quarterPrompt);
    expect(month.itemCount).toBe(1);
    expect(quarter.itemCount).toBe(3);
    expect(quarter.text).not.toContain("RRULE:");
    expect(quarter.text.split("BEGIN:VEVENT")).toHaveLength(4);
    for (const text of [month.text, quarter.text, monthIcs.text, quarterPrompt.text]) {
      expect(text).toContain("CNY 10.00");
      expect(text.includes("1000")).toBe(false);
    }
    expect(month.text).toContain("不要修改任何日期、金额、币种、周期或提前提醒天数。");
    expect(quarter.text).toContain("DTSTAMP:");
    const logged = env.events.filter((item) => item.event === "calendar_export_done");
    expect(logged).toHaveLength(4);
    for (const item of logged) {
      expect(Object.keys(item.fields ?? {}).sort()).toEqual(["channel", "item_count"]);
    }
  });

  it("previews and commits a wechat csv after a pre-import snapshot", () => {
    const env = boot();
    const bank = env.controller.accountChoices().find((item) => item.name === "微信零钱");
    const workspace = env.controller.currentWorkspace();
    if (bank === undefined || workspace === null) {
      throw new Error("没有资金账户");
    }
    const preview = env.controller.previewImport({ csvText: CSV, fundingAccountId: bank.id });
    mustOk(preview);
    expect(preview).toMatchObject({ added: 1, transfer: 1, skipped: 1, snapshotPath: null });
    const snapDir = path.join(env.filesRoot, "snapshots");
    expect(env.fs.list(snapDir).filter((name) => name.startsWith("before-import-"))).toEqual([]);
    expect(journalCount(env.live.db)).toBe(0);
    const committed = env.controller.commitImport({ csvText: CSV, fundingAccountId: bank.id });
    mustOk(committed);
    expect(committed).toMatchObject({ added: 1, transfer: 1, skipped: 1 });
    const file = env.fs.list(snapDir).find((name) => name.startsWith("before-import-"));
    if (file === undefined) {
      throw new Error("没有导入前快照");
    }
    const snap = openNodeSqlExecutor(path.join(snapDir, file));
    expect(journalCount(snap)).toBe(0);
    snap.closeSync();
    expect(journalCount(env.live.db)).toBeGreaterThan(0);
    const activity = calculateHistoricalActivity(env.live.store, env.actor, workspace.id);
    if (!activity.ok) {
      throw new Error(activity.error.message);
    }
    expect(activity.value.expenseMinor).toBe(2000);
  });

  it("saves keys, font, backup, and sanitized logs", async () => {
    const env = boot();
    mustOk(await env.controller.saveDualModel({
      chatBaseUrl: "https://example.invalid/v1", chatModel: "fixture", chatApiKey: SENTINEL,
      visionBaseUrl: "https://example.invalid/v1", visionModel: "fixture", visionApiKey: SENTINEL,
    }));
    expect(env.controller.aiAvailable()).toBe(true);
    expect(await env.secrets.getSecret("flowbook.ai.chat") ?? "").toContain(SENTINEL);
    expect(JSON.stringify(await env.controller.readDualModel())).not.toContain(SENTINEL);
    mustOk(await env.controller.savePreferenceStatus({ fontPreference: "noto_sans_sc", privacyHidden: true }));
    const raw = env.fs.readBytes(path.join(env.filesRoot, "preferences.json"));
    expect(JSON.parse(new TextDecoder().decode(raw ?? new Uint8Array()))).toMatchObject({ fontPreference: "noto_sans_sc", privacyHidden: true });
    const again = await env.controller.readPreferenceStatus();
    mustOk(again);
    expect(again.fontPreference).toBe("noto_sans_sc");
    const packed = env.controller.exportBackup();
    mustOk(packed);
    expect([...packed.bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    mustOk(env.controller.createAccountFromPicker({
      name: "临时户", last4: "", currency: "CNY", groupKind: "liquid", openingBalanceText: "1.00", includeInNetWorth: true, presetCode: null,
    }));
    mustOk(env.controller.restoreBackup(packed.bytes));
    const names = env.controller.accountChoices().map((item) => item.name);
    expect(names).not.toContain("临时户");
    expect(names).toContain("微信零钱");
    const logs = await env.controller.exportLogs();
    mustOk(logs);
    expect(logs.text).toContain("log_export_done");
    expect(logs.text).not.toContain(SENTINEL);
    const fontLog = env.events.find((item) => item.event === "settings_saved" && item.fields?.font_preference === "noto_sans_sc");
    expect(Object.keys(fontLog?.fields ?? {}).sort()).toEqual(["font_preference", "privacy_hidden"]);
  });
});
