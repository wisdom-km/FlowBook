import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  REASON,
  domainError,
  err,
  postStandard,
  type ActorContext,
  type CommandContext,
  type DomainError,
  type JournalEntry,
  type Result,
} from "@flowbook/core";
import { LogLine, type AppLogger, type LogFields } from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { migrate } from "../src/adapters/sqlite/migrations";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import type { AccountDraft } from "../src/adapters/sqlite/sqliteCatalog";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const DAY = "2026-12-23";
const PERIOD = "2026-12";
const NOW = "2026-12-23T00:00:00.000Z";
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) {
    throw new Error(result.error.reasonCode);
  }
  return result.value;
}

function context(actor: ActorContext): CommandContext {
  const write =
    (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      LogLine.format({ timestamp: NOW, level, event, requestId, module, fields });
    };
  const logger: AppLogger = { info: write("INFO"), warn: write("WARN"), error: write("ERROR") };
  return { actor, requestId: "req-guard", logger, nowIso: NOW };
}

function openPersonal(): { store: SqliteLedgerStore; actor: ActorContext; ctx: CommandContext; file: string; dir: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-guard-"));
  const file = path.join(dir, "ledger.db");
  const store = openSqliteLedgerStore(openNodeSqlExecutor(file));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p"] };
  must(store.createWorkspace(actor, {
    id: "ws-p",
    type: "personal",
    name: "个人",
    baseCurrency: "CNY",
    themeKey: null,
    defaultAccountId: null,
    createdAt: NOW,
    archivedAt: null,
  }));
  const cash: AccountDraft = {
    id: "cash",
    workspaceId: "ws-p",
    groupKind: "liquid",
    name: "现金户",
    currency: "CNY",
    includeInNetWorth: true,
    openingBalanceMinor: 20_000,
    openingRateE6: 1_000_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    subtype: null,
    bankPresetCode: null,
    cardLast4: null,
    creditLimitMinor: null,
  };
  const spend: AccountDraft = { ...cash, id: "spend", name: "支出", includeInNetWorth: false, openingBalanceMinor: 0 };
  must(store.createAccount(actor, cash));
  must(store.createAccount(actor, spend));
  return { store, actor, ctx: context(actor), file, dir };
}

function sampleEntry(id: string): JournalEntry {
  return {
    id,
    workspaceId: "ws-p",
    entryKind: "standard",
    approvalStatus: "posted",
    txDate: DAY,
    accrualPeriod: PERIOD,
    description: "半笔",
    categoryId: null,
    categoryKind: "expense",
    source: null,
    importFingerprint: null,
    linkedEntryId: null,
    parentEntryId: null,
    lockedAt: null,
    createdBy: "user-1",
    approvedBy: null,
  };
}

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("sqlite ledger guards", () => {
  it("rolls back when a command returns err or throws, and rejects a duplicate entry id", () => {
    const { store, actor, ctx } = openPersonal();
    const rolled = store.runInTransaction((tx) => {
      tx.insertEntry(sampleEntry("half-err"));
      return err(domainError(REASON.notFound, "回滚"));
    });
    expect(rolled.ok).toBe(false);
    expect(() =>
      store.runInTransaction((tx) => {
        tx.insertEntry(sampleEntry("half-throw"));
        throw new Error("中途失败");
      }),
    ).toThrow("中途失败");
    expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(0);
    must(postStandard(store, ctx, {
      entryId: "exp-1",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "支出",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 100,
    }));
    expect(() =>
      postStandard(store, ctx, {
        entryId: "exp-1",
        workspaceId: "ws-p",
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "重复",
        categoryKind: "expense",
        categoryId: null,
        paymentAccountId: "cash",
        categoryAccountId: "spend",
        amountMinor: 100,
      }),
    ).toThrow("分录 id 重复。");
    expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(1);
  });

  it("refuses an accountant read of a personal workspace", () => {
    const { store } = openPersonal();
    const accountant: ActorContext = { userId: "acct", role: "accountant", authorizedWorkspaceIds: ["ws-p"] };
    const denied = store.getWorkspace(accountant, "ws-p");
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.error.reasonCode).toBe(REASON.accountantPersonalForbidden);
    }
    expect(must(store.listWorkspaces(accountant))).toHaveLength(0);
    const accounts = store.listAccounts(accountant, "ws-p");
    expect(accounts.ok).toBe(false);
  });

  it("round-trips catalog rows and keeps audit logs append-only", () => {
    const { store, actor, file, dir } = openPersonal();
    must(store.saveCategory(actor, {
      id: "cat-1",
      workspaceId: "ws-p",
      kind: "expense",
      name: "餐饮",
      iconKey: "meal",
      archivedAt: null,
    }));
    must(store.saveTag(actor, { id: "tag-1", workspaceId: "ws-p", name: "出差" }));
    must(store.saveCounterparty(actor, { id: "cp-1", workspaceId: "ws-p", name: "某往来", archivedAt: null }));
    must(store.saveProject(actor, { id: "prj-1", workspaceId: "ws-p", name: "某项目", archivedAt: null }));
    must(store.saveRecurringRule(actor, {
      id: "rule-1",
      workspaceId: "ws-p",
      name: "月费",
      ruleKind: "subscription",
      mode: "floating_draft",
      billingCycle: "monthly",
      intervalDays: null,
      accountId: "cash",
      currency: "CNY",
      amountMinor: 2_000,
      nextRunDate: "2026-12-30",
      autoRenew: false,
      trialEndDate: null,
      toCancel: false,
      remindDaysBefore: 2,
      status: "paused",
      lastActualAmountMinor: null,
    }));
    must(store.saveFxRate(actor, {
      workspaceId: "ws-p",
      baseCurrency: "USD",
      quoteCurrency: "CNY",
      rateDate: DAY,
      rateE6: 7_200_000,
      source: "fallback",
    }));
    must(store.saveFxRate(actor, {
      workspaceId: "ws-p",
      baseCurrency: "USD",
      quoteCurrency: "CNY",
      rateDate: DAY,
      rateE6: 7_100_000,
      source: "manual",
    }));
    const merchant = must(store.saveMerchantOverride(actor, {
      id: "m-1",
      workspaceId: "ws-p",
      merchantKey: "shop-key",
      categoryId: "cat-1",
      updatedAt: NOW,
    }));
    must(store.appendAuditLog(actor, {
      id: "audit-1",
      workspaceId: "ws-p",
      requestId: "req-guard",
      event: "settings_saved",
      reasonCode: null,
      createdAt: NOW,
    }));
    expect(must(store.listCategories(actor, "ws-p"))[0]?.name).toBe("餐饮");
    expect(must(store.listTags(actor, "ws-p"))[0]?.name).toBe("出差");
    expect(must(store.listCounterparties(actor, "ws-p"))[0]?.name).toBe("某往来");
    expect(must(store.listProjects(actor, "ws-p"))[0]?.name).toBe("某项目");
    expect(must(store.listRecurringRules(actor, "ws-p"))[0]?.status).toBe("paused");
    expect(must(store.findFxRate(actor, "ws-p", "USD", "CNY", DAY))?.rateE6).toBe(7_100_000);
    expect(must(store.findMerchantOverride(actor, "ws-p", "shop-key"))?.id).toBe(merchant.id);
    expect(must(store.listAuditLogs(actor, "ws-p"))).toHaveLength(1);
    const current = opened.pop();
    if (!current) {
      throw new Error("测试库没有打开。");
    }
    current.store.close();
    const db = openNodeSqlExecutor(file);
    migrate(db);
    expect(() => db.runSync("UPDATE audit_logs SET event = ? WHERE id = ?", "hacked", "audit-1")).toThrow(/append-only/);
    expect(() => db.runSync("DELETE FROM audit_logs WHERE id = ?", "audit-1")).toThrow(/append-only/);
    db.closeSync();
    rmSync(dir, { recursive: true, force: true });
  });
});
