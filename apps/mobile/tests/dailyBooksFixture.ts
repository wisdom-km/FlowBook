import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LogLine, type ActorContext, type AiGatewayPort, type AppLogger, type DomainError, type LogFields, type RecurringRule, type Result } from "@flowbook/core";
import { afterEach } from "vitest";
import type { AccountDraft } from "../src/adapters/sqlite/sqliteCatalog";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController } from "../src/composition/appController";
import type { PostOutcome } from "../src/composition/invoicePost";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
export const DAY = "2026-12-10";
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

export function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

export function mustPost(outcome: PostOutcome): void {
  if (!outcome.posted) {
    throw new Error(`${outcome.reasonCode ?? ""} ${outcome.message}`);
  }
}

export function yes<T extends { ok: boolean }>(model: T): asserts model is T & { ok: true } {
  if (!model.ok) {
    const message = "message" in model ? model.message : "failed";
    throw new Error(typeof message === "string" ? message : "failed");
  }
}

function logger(): AppLogger {
  const write = (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      LogLine.format({ timestamp: NOW, level, event, requestId, module, fields });
    };
  return { info: write("INFO"), warn: write("WARN"), error: write("ERROR") };
}

export function account(input: Pick<AccountDraft, "id" | "workspaceId" | "name" | "groupKind" | "includeInNetWorth" | "openingBalanceMinor" | "currency"> & Partial<AccountDraft>): AccountDraft {
  return {
    openingRateE6: 1_000_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    subtype: null,
    bankPresetCode: null,
    cardLast4: null,
    creditLimitMinor: null,
    ...input,
  };
}

export function rule(input: Pick<RecurringRule, "id" | "name" | "amountMinor"> & Partial<RecurringRule>): RecurringRule {
  return {
    workspaceId: "ws-p",
    mode: "auto_post",
    ruleKind: "subscription",
    accountId: "cash",
    billingCycle: "monthly",
    intervalDays: null,
    currency: "CNY",
    autoRenew: true,
    trialEndDate: null,
    toCancel: false,
    remindDaysBefore: 3,
    status: "active",
    nextRunDate: "2026-12-20",
    lastActualAmountMinor: null,
    ...input,
  };
}

export function openBooks(now = NOW, gateway: AiGatewayPort | null = null): { store: SqliteLedgerStore; actor: ActorContext; controller: AppController; restartController(): AppController } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-4b1-"));
  const store = openSqliteLedgerStore(openNodeSqlExecutor(path.join(dir, "ledger.db")));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p", "ws-c"] };
  const stamp = "2026-12-01T00:00:00.000Z";
  must(store.createWorkspace(actor, { id: "ws-p", type: "personal", name: "个人", baseCurrency: "CNY", themeKey: null, defaultAccountId: null, createdAt: stamp, archivedAt: null }));
  must(store.createWorkspace(actor, { id: "ws-c", type: "company", name: "公司", baseCurrency: "CNY", themeKey: null, defaultAccountId: null, createdAt: stamp, archivedAt: null }));
  const rows: AccountDraft[] = [
    account({ id: "cash", workspaceId: "ws-p", name: "现金户", groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 500_000, currency: "CNY", bankPresetCode: "cmb", cardLast4: "1234" }),
    account({ id: "card2", workspaceId: "ws-p", name: "第二卡", groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 100_000, currency: "CNY", bankPresetCode: "cmb", cardLast4: "5678" }),
    account({ id: "spend", workspaceId: "ws-p", name: "支出", groupKind: "liquid", includeInNetWorth: false, openingBalanceMinor: 0, currency: "CNY" }),
    account({ id: "jpy-spend", workspaceId: "ws-p", name: "日元支出", groupKind: "liquid", includeInNetWorth: false, openingBalanceMinor: 0, currency: "JPY" }),
    account({ id: "recv", workspaceId: "ws-p", name: "应收", groupKind: "receivable", includeInNetWorth: true, openingBalanceMinor: 0, currency: "CNY" }),
    account({ id: "gold", workspaceId: "ws-p", name: "估值", groupKind: "valuation", includeInNetWorth: true, openingBalanceMinor: 10_000, currency: "CNY" }),
    account({ id: "co-cash", workspaceId: "ws-c", name: "公司现金", groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 2_000_000, currency: "CNY" }),
    account({ id: "co-spend", workspaceId: "ws-c", name: "公司费用", groupKind: "liquid", includeInNetWorth: false, openingBalanceMinor: 0, currency: "CNY" }),
    account({ id: "co-pay", workspaceId: "ws-c", name: "应付", groupKind: "liability", includeInNetWorth: true, openingBalanceMinor: 0, currency: "CNY" }),
  ];
  for (const row of rows) {
    must(store.createAccount(actor, row));
  }
  let request = 0;
  let entry = 0;
  const restartController = () => createAppController({
    store,
    logger: logger(),
    gateway,
    fx: null,
    chat: createChatWorkspaceStore(),
    actor,
    now: () => now,
    requestId: () => `req-${request += 1}`,
    entryId: () => `ent-${entry += 1}`,
  });
  return { store, actor, controller: restartController(), restartController };
}

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
});

