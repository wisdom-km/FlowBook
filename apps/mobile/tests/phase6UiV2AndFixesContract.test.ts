import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  calculateHistoricalActivity,
  convertMinor,
  crossRateE6,
  domainError,
  err,
  formatMinor,
  nativeBalance,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type LogFields,
  type SecretStorePort,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { RollingFileLogger } from "../src/adapters/logging/rollingFileLogger";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";
import { readSessions } from "../src/adapters/storage/sidecarJson";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController } from "../src/composition/appController";
import { chatSessionPath } from "../src/composition/chatHistory";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { formatDisplayMoney, formatNumberOnly } from "../src/ui/tokens/moneyFormat";
import { decideHardwareBack, type BackNavState } from "../src/ui/screens/backNavigation";
import { APP_THEMES, resolveAppTheme, surfacesDiffer } from "../src/ui/tokens/themes";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const gateway: AiGatewayPort = {
  async streamChat() { return err(domainError("gateway_failed", "离线")); },
  async extractVision() { return err(domainError("gateway_failed", "离线")); },
  async testModelConnection() { return err(domainError("gateway_failed", "network")); },
};
interface Env {
  readonly dir: string;
  readonly fs: FileSystemPort;
  readonly filesRoot: string;
  readonly actor: ActorContext;
  readonly controller: AppController;
  readonly events: { event: string; fields?: LogFields }[];
  readonly live: { store: SqliteLedgerStore; db: SqlExecutor };
}
const opened: Env[] = [];

function mustOk<T extends { ok: boolean }>(value: T): asserts value is T & { ok: true } {
  if (!value.ok) {
    throw new Error("message" in value && typeof value.message === "string" ? value.message : "失败");
  }
}

function logging(fs: FileSystemPort, logsDir: string, events: Env["events"]): AppLogger {
  const file = new RollingFileLogger({ fs, logsDir, now: () => new Date(NOW) });
  const call = (level: "info" | "warn" | "error") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      events.push(fields === undefined ? { event } : { event, fields });
      file[level](event, requestId, module, fields);
    };
  return { info: call("info"), warn: call("warn"), error: call("error") };
}

function secrets(): SecretStorePort {
  const map = new Map<string, string>();
  return { async getSecret(key) { return map.get(key) ?? null; }, async setSecret(key, value) { map.set(key, value); }, async deleteSecret(key) { map.delete(key); } };
}

function openEnv(): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-p6-"));
  const dbPath = path.join(dir, "ledger.db");
  const filesRoot = path.join(dir, "files");
  const fs = nodeFileSystem();
  const db = openNodeSqlExecutor(dbPath);
  const live = { store: openSqliteLedgerStore(db), db };
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const events: Env["events"] = [];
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
      fs, db, dbPath, filesRoot, secrets: secrets(), openGateway: () => gateway,
      biometric: { async isAvailable() { return true; }, async authenticate() { return true; } },
      openAt: (target) => {
        const nextDb = openNodeSqlExecutor(target);
        const store = openSqliteLedgerStore(nextDb);
        if (target === dbPath) {
          live.store = store;
          live.db = nextDb;
        }
        return { store, db: nextDb, close: () => store.close() };
      },
    },
  });
  const env = { dir, fs, filesRoot, actor, controller, events, live };
  opened.push(env);
  return env;
}

function boot(): Env {
  const env = openEnv();
  mustOk(env.controller.completeColdStart({ personalName: "个人日常", baseCurrency: "CNY", companyName: "公司日常", presetCodes: ["wechat-balance"] }));
  return env;
}

afterEach(() => {
  for (const env of opened) {
    env.live.store.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 6 ui v2 and fixes", () => {
  it("lazily creates a hidden same-currency adjuster for HKD and USD", () => {
    const env = boot();
    const workspace = env.controller.currentWorkspace();
    if (workspace === null) {
      throw new Error("没有账本");
    }
    const before = calculateHistoricalActivity(env.live.store, env.actor, workspace.id, "2026-12");
    mustOk(before);
    const hkd = env.controller.createAccountFromPicker({ name: "众安银行", last4: "", currency: "HKD", groupKind: "liquid", openingBalanceText: "0", includeInNetWorth: true, presetCode: "za-bank" });
    const usd = env.controller.createAccountFromPicker({ name: "Chase", last4: "", currency: "USD", groupKind: "liquid", openingBalanceText: "0", includeInNetWorth: true, presetCode: "chase" });
    mustOk(hkd);
    mustOk(usd);
    expect(env.controller.calibrateAccount({ accountId: hkd.accountId, amountText: "1000" }).posted).toBe(true);
    expect(env.controller.calibrateAccount({ accountId: usd.accountId, amountText: "20" }).posted).toBe(true);
    const rows = env.controller.accountChoices();
    expect(rows.filter((row) => row.name === "校准调整" && row.currency === "HKD" && !row.includeInNetWorth)).toHaveLength(1);
    expect(rows.filter((row) => row.name === "校准调整" && row.currency === "USD" && !row.includeInNetWorth)).toHaveLength(1);
    expect(nativeBalance(mustAccount(env, hkd.accountId), mustLines(env, hkd.accountId))).toBe(100_000);
    const after = calculateHistoricalActivity(env.live.store, env.actor, workspace.id, "2026-12");
    mustOk(after);
    expect(after.value.expenseMinor).toBe(before.value.expenseMinor);
    const failed = env.controller.calibrateAccount({ accountId: hkd.accountId, amountText: "abc" });
    expect(failed.posted).toBe(false);
    const warned = env.events.filter((item) => item.event === "account_calibrate_failed");
    expect(warned).toHaveLength(1);
    expect(warned[0]?.fields).toMatchObject({ reason_code: "money_not_integer_minor", currency: "HKD" });
    expect(JSON.stringify(warned[0]?.fields)).not.toMatch(/amount|balance|众安|Chase/);
  });

  it("hides transition accounts and totals foreign currency in native minor", async () => {
    const env = boot();
    const hkd = env.controller.createAccountFromPicker({ name: "众安银行", last4: "", currency: "HKD", groupKind: "liquid", openingBalanceText: "100", includeInNetWorth: true, presetCode: "za-bank" });
    mustOk(hkd);
    expect(env.controller.calibrateAccount({ accountId: hkd.accountId, amountText: "1000" }).posted).toBe(true);
    const model = await env.controller.assets();
    mustOk(model);
    const names = model.groups.flatMap((group) => group.accounts.map((account) => account.name));
    expect(names).not.toContain("校准调整");
    expect(names).not.toContain("日常支出");
    expect(names).not.toContain("日常收入");
    expect(model.groups.map((group) => group.title)).toEqual(["流动资金", "估值/定期资产", "借出", "负债"]);
    const total = model.currencyTotals.find((row) => row.currency === "HKD");
    expect(total?.nativeMinor).toBe(100_000);
    const row = model.groups.flatMap((group) => group.accounts).find((account) => account.id === hkd.accountId);
    expect(row?.baseEquivalentMinor).toBe(convertMinor(100_000, crossRateE6("HKD", "CNY"), "HKD", "CNY"));
    expect(model.fxNote).toBe("参考汇率 · 离线估算");
  });

  it("formats trailing currency without changing core formatMinor", () => {
    expect(formatDisplayMoney(3800, "CNY", false, "expense")).toBe("-38.00 CNY");
    expect(formatDisplayMoney(1_850_000, "CNY", false, "income")).toBe("+18,500.00 CNY");
    expect(formatDisplayMoney(10_000_000, "HKD", false, "neutral")).toBe("100,000.00 HKD");
    expect(formatDisplayMoney(1500, "JPY", false, "neutral")).toBe("1,500 JPY");
    expect(formatDisplayMoney(100, "CNY", true, "expense")).toBe("****");
    expect(formatNumberOnly(104_588_900, "CNY", false)).toBe("1,045,889.00");
    expect(formatMinor(1234, "CNY")).toBe("CNY 12.34");
  });

  it("keeps ten themes distinct and does not clobber saved preferences", async () => {
    expect(APP_THEMES).toHaveLength(10);
    for (const theme of APP_THEMES) {
      expect(surfacesDiffer(theme)).toBe(true);
      expect(theme.onPrimary).toBe("#FFFFFF");
    }
    const env = boot();
    mustOk(await env.controller.setBiometricEnabled(true));
    mustOk(await env.controller.savePreferenceStatus({ fontPreference: "noto_sans_sc", privacyHidden: true }));
    mustOk(await env.controller.saveAppearance({ personalThemeId: "warm_paper", companyThemeId: "sea_indigo", companyIndependentTheme: false, thinkGear: "high" }));
    mustOk(await env.controller.savePreferenceStatus({ fontPreference: "noto_sans_sc", privacyHidden: true }));
    const look = await env.controller.readAppearance();
    mustOk(look);
    expect(look.biometricLock).toBe(true);
    expect(look.privacyHidden).toBe(true);
    expect(look.fontPreference).toBe("noto_sans_sc");
    expect(look.personalThemeId).toBe("warm_paper");
    expect(look.thinkGear).toBe("high");
    expect(resolveAppTheme({ workspaceType: "company", personalThemeId: look.personalThemeId, companyThemeId: look.companyThemeId, companyIndependentTheme: true }).id).toBe("sea_indigo");
    expect(resolveAppTheme({ workspaceType: "company", personalThemeId: look.personalThemeId, companyThemeId: look.companyThemeId, companyIndependentTheme: look.companyIndependentTheme }).id).toBe("warm_paper");
  });

  it("isolates chat sessions by workspace and closes the drawer first", async () => {
    const env = boot();
    const personal = env.controller.currentWorkspace();
    if (personal === null) {
      throw new Error("没有账本");
    }
    const created = await env.controller.createChatSession();
    if ("ok" in created) {
      throw new Error(created.message);
    }
    await env.controller.sendMessage("午饭花了多少");
    const listed = await env.controller.listChatSessions("午饭");
    expect([...listed.pinned, ...listed.recent].some((row) => row.title.includes("午饭"))).toBe(true);
    const pinned = await env.controller.togglePinChatSession(created.id);
    if ("ok" in pinned && pinned.ok === false) {
      throw new Error(pinned.message);
    }
    const company = env.controller.otherWorkspaces().find((row) => row.type === "company");
    if (company === undefined) {
      throw new Error("没有公司账本");
    }
    expect(env.controller.requestSwitch(company.id).ok).toBe(true);
    expect(env.controller.confirmSwitch().ok).toBe(true);
    const foreign = await env.controller.listChatSessions("午饭");
    expect(foreign.pinned).toEqual([]);
    expect(foreign.recent).toEqual([]);
    const personalFile = await readSessions(env.fs, chatSessionPath(env.filesRoot, personal.id), { logger: logging(env.fs, path.join(env.dir, "logs2"), []), requestId: "read" });
    expect(personalFile.sessions.some((session) => session.turns.some((turn) => turn.text.includes("午饭")))).toBe(true);
    expect(env.controller.confirmSwitch().ok).toBe(false);
    expect(env.controller.requestSwitch(personal.id).ok).toBe(true);
    expect(env.controller.confirmSwitch().ok).toBe(true);
    const picked = await env.controller.selectChatSession(created.id);
    if ("ok" in picked && picked.ok === false) {
      throw new Error(picked.message);
    }
    expect(env.controller.messages().some((row) => row.text.includes("午饭"))).toBe(true);
    mustOk(await env.controller.deleteChatSession(created.id));
    const gone = await env.controller.listChatSessions("");
    expect([...gone.pinned, ...gone.recent].some((row) => row.id === created.id)).toBe(false);
    const home: BackNavState = { drawerOpen: true, cardOpen: true, switchOpen: true, calendarOpen: true, overlayDepth: 2, stackDepth: 3, tab: "assets", exitArmedAt: null };
    expect(decideHardwareBack(home, Date.parse(NOW)).effect.type).toBe("close-drawer");
  });
});

function mustAccount(env: Env, accountId: string) {
  const account = env.live.store.getAccount(env.actor, accountId);
  mustOk(account);
  return account.value;
}

function mustLines(env: Env, accountId: string) {
  const lines = env.live.store.listAccountLines(env.actor, accountId);
  mustOk(lines);
  return lines.value;
}
