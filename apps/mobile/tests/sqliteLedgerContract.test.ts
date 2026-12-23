import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildLedgerDigest,
  calculateAssets,
  calculateHistoricalActivity,
  correctOpeningBalance,
  lockAccrualPeriod,
  postBadDebt,
  postLending,
  postPersonalAdvance,
  postRefund,
  postRepayment,
  postShareholderLoan,
  postStandard,
  postTransfer,
  reconcileBalance,
  setIncludeInNetWorth,
  settleLinks,
  updateValuationBalance,
  voidEntry,
  type Account,
  type ActorContext,
  type CommandContext,
  type DomainError,
  type Result,
} from "@flowbook/core";
import { LogLine, type AppLogger, type LogFields } from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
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
  return { actor, requestId: "req-sqlite", logger, nowIso: NOW };
}

function account(id: string, workspaceId: string, groupKind: Account["groupKind"], include = true, opening = 0): AccountDraft {
  return {
    id,
    workspaceId,
    groupKind,
    name: id,
    currency: "CNY",
    includeInNetWorth: include,
    openingBalanceMinor: opening,
    openingRateE6: 1_000_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    subtype: "bank",
    bankPresetCode: id === "cash" ? "icbc" : null,
    cardLast4: id === "cash" ? "1234" : null,
    creditLimitMinor: null,
  };
}

function openBook(): { store: SqliteLedgerStore; actor: ActorContext; ctx: CommandContext; file: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-ledger-"));
  const file = path.join(dir, "ledger.db");
  const store = openSqliteLedgerStore(openNodeSqlExecutor(file));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p", "ws-c"] };
  const ctx = context(actor);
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
  must(store.createWorkspace(actor, {
    id: "ws-c",
    type: "company",
    name: "公司",
    baseCurrency: "CNY",
    themeKey: null,
    defaultAccountId: null,
    createdAt: NOW,
    archivedAt: null,
  }));
  for (const item of [
    account("cash", "ws-p", "liquid", true, 20_000),
    account("spend", "ws-p", "liquid", false),
    account("income", "ws-p", "liquid", false),
    account("recv", "ws-p", "receivable"),
    account("loan", "ws-p", "liability"),
    account("sink", "ws-p", "liquid", false),
    account("pocket", "ws-p", "liquid"),
    account("val", "ws-p", "valuation"),
    account("co-cash", "ws-c", "liquid"),
    account("co-spend", "ws-c", "liquid", false),
    account("co-pay", "ws-c", "liability"),
    account("co-loan", "ws-c", "liability"),
  ]) {
    must(store.createAccount(actor, item));
  }
  return { store, actor, ctx, file };
}

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("sqlite ledger contract", () => {
  it("posts a standard expense and reads it from a reopened file", () => {
    const { store, actor, ctx, file } = openBook();
    const posted = must(postStandard(store, ctx, {
      entryId: "exp-1",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "午餐",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 10_000,
    }));
    expect(posted.approvalStatus).toBe("posted");
    const profile = must(store.readAccountProfile(actor, "cash"));
    expect(profile.bankPresetCode).toBe("icbc");
    expect(profile.cardLast4).toBe("1234");
    const current = opened.pop();
    if (!current) {
      throw new Error("测试库没有打开。");
    }
    current.store.close();
    const again = openSqliteLedgerStore(openNodeSqlExecutor(file));
    opened.push({ store: again, dir: current.dir });
    const entries = must(again.listEntries(actor, "ws-p"));
    expect(entries.map((entry) => entry.id)).toContain("exp-1");
    const lines = must(again.listEntryLines(actor, "exp-1"));
    expect(lines.reduce((sum, line) => sum + (line.direction === "debit" ? line.baseAmountMinor : -line.baseAmountMinor), 0)).toBe(0);
    expect(must(calculateAssets(again, actor, "ws-p")).netWorthMinor).toBe(10_000);
    expect(must(calculateHistoricalActivity(again, actor, "ws-p", PERIOD)).expenseMinor).toBe(10_000);
  });

  it("runs transfer, advance, shareholder loan, settlement, lending, repayment, bad debt, and refund", () => {
    const { store, ctx } = openBook();
    must(postTransfer(store, ctx, {
      entryId: "tr-1",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "转账",
      fromAccountId: "cash",
      toAccountId: "pocket",
      fromAmountMinor: 1_000,
      toAmountMinor: 1_000,
    }));
    must(postPersonalAdvance(store, ctx, {
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "垫付",
      amountMinor: 3_000,
      personal: { entryId: "adv-p", workspaceId: "ws-p", cashAccountId: "cash", receivableAccountId: "recv" },
      company: { entryId: "adv-c", workspaceId: "ws-c", expenseAccountId: "co-spend", payableAccountId: "co-pay" },
    }));
    must(postShareholderLoan(store, ctx, {
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "股东借款",
      amountMinor: 2_000,
      personal: { entryId: "sh-p", workspaceId: "ws-p", cashAccountId: "cash", receivableAccountId: "recv" },
      company: { entryId: "sh-c", workspaceId: "ws-c", cashAccountId: "co-cash", liabilityAccountId: "co-loan" },
    }));
    expect(must(settleLinks(store, ctx, {
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "核销",
      personalWorkspaceId: "ws-p",
      companyWorkspaceId: "ws-c",
      items: [{
        linkId: "set-1",
        amountMinor: 3_000,
        personalAdvanceEntryId: "adv-p",
        companyAdvanceEntryId: "adv-c",
        personalSettleEntryId: "set-p",
        companySettleEntryId: "set-c",
        personalCashAccountId: "cash",
        personalReceivableAccountId: "recv",
        companyCashAccountId: "co-cash",
        companyPayableAccountId: "co-pay",
      }],
    })).count).toBe(1);
    must(postLending(store, ctx, {
      entryId: "lend-1",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "借出",
      cashAccountId: "cash",
      principalAccountId: "recv",
      amountMinor: 5_000,
      kind: "lending",
    }));
    must(postRepayment(store, ctx, {
      entryId: "repay-1",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "收回",
      cashAccountId: "cash",
      principalAccountId: "recv",
      amountMinor: 2_000,
      originalEntryId: "lend-1",
      linkId: "repay-link",
    }));
    must(postBadDebt(store, ctx, {
      entryId: "bad-1",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "坏账",
      receivableAccountId: "recv",
      sinkAccountId: "sink",
      originalEntryId: "lend-1",
      linkId: "bad-link",
      amountMinor: 1_000,
    }));
    must(postStandard(store, ctx, {
      entryId: "exp-2",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "支出",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 4_000,
    }));
    const refund = must(postRefund(store, ctx, {
      entryId: "refund-1",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "退款",
      cashAccountId: "cash",
      principalAccountId: "spend",
      amountMinor: 1_000,
      originalEntryId: "exp-2",
    }));
    expect(refund.entryKind).toBe("refund");
    expect(must(store.listSettlementLinks(ctx.actor, "ws-p")).length).toBeGreaterThan(0);
  });

  it("reconciles, corrects opening, updates valuation, toggles net worth, voids, locks, and digests", () => {
    const { store, actor, ctx } = openBook();
    expect(must(reconcileBalance(store, ctx, {
      entryId: "recon-1",
      workspaceId: "ws-p",
      accountId: "pocket",
      offsetAccountId: "income",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "校准",
      actualBalanceMinor: 500,
    })).changed).toBe(true);
    expect(must(correctOpeningBalance(store, ctx, { accountId: "cash", openingBalanceMinor: 30_000 })).openingBalanceMinor).toBe(30_000);
    expect(must(updateValuationBalance(store, ctx, { accountId: "val", balanceMinor: 5_000 })).openingBalanceMinor).toBe(5_000);
    expect(must(setIncludeInNetWorth(store, ctx, "spend", true)).includeInNetWorth).toBe(true);
    must(postStandard(store, ctx, {
      entryId: "exp-3",
      workspaceId: "ws-p",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "待冲",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 100,
    }));
    expect(must(voidEntry(store, ctx, { workspaceId: "ws-p", entryId: "exp-3", voidEntryId: "void-3" })).entryKind).toBe("void");
    expect(must(lockAccrualPeriod(store, ctx, "ws-p", "2026-11")).count).toBe(0);
    expect(must(store.isPeriodLocked(actor, "ws-p", "2026-11"))).toBe(true);
    const rule = must(store.saveRecurringRule(actor, {
      id: "sub-1",
      workspaceId: "ws-p",
      name: "云服务",
      ruleKind: "subscription",
      mode: "auto_post",
      billingCycle: "monthly",
      intervalDays: null,
      accountId: "cash",
      currency: "CNY",
      amountMinor: 1_000,
      nextRunDate: "2026-12-28",
      autoRenew: true,
      trialEndDate: null,
      toCancel: false,
      remindDaysBefore: 1,
      status: "active",
      lastActualAmountMinor: null,
    }));
    const digest = must(buildLedgerDigest({
      store,
      actor,
      workspaceId: "ws-p",
      accrualPeriod: PERIOD,
      rules: must(store.listRecurringRules(actor, "ws-p")),
      calendar: {
        year: 2026,
        month: 12,
        rules: [rule],
        cards: [],
        agreements: [],
        workspaceType: "personal",
        filter: "all",
        workspaceId: "ws-p",
      },
      history: [],
      userText: "本月怎么样",
    }));
    const userText = digest.messages[1]?.content ?? "";
    expect(digest.facts.subscriptionMonthlyMinor).toBe(1_000);
    expect(digest.facts.valuationMinor).toBe(5_000);
    expect(userText).toContain("net_worth=CNY");
    expect(userText).toContain("subscription_monthly=CNY 10.00");
  });
});
