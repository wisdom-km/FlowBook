import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  LogLine,
  annualProjectedMinor,
  calculateAssets,
  calculateHistoricalActivity,
  evaluateDueRules,
  inferExchangeRateE6,
  monthlyEquivalentMinor,
  nativeBalance,
  ok,
  type ActorContext,
  type AppLogger,
  type DomainError,
  type LogFields,
  type RecurringRule,
  type Result,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import type { AccountDraft } from "../src/adapters/sqlite/sqliteCatalog";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController } from "../src/composition/appController";
import type { EntryFormInput, StreamFilter } from "../src/ui/model/dailyModels";
import type { PostOutcome } from "../src/composition/invoicePost";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const DAY = "2026-12-10";
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

function mustPost(outcome: PostOutcome): void {
  if (!outcome.posted) {
    throw new Error(`${outcome.reasonCode ?? ""} ${outcome.message}`);
  }
}

function logger(): AppLogger {
  const write = (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      LogLine.format({ timestamp: NOW, level, event, requestId, module, fields });
    };
  return { info: write("INFO"), warn: write("WARN"), error: write("ERROR") };
}

function account(input: Pick<AccountDraft, "id" | "workspaceId" | "name" | "groupKind" | "includeInNetWorth" | "openingBalanceMinor" | "currency"> & Partial<AccountDraft>): AccountDraft {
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

function rule(input: Pick<RecurringRule, "id" | "name" | "amountMinor"> & Partial<RecurringRule>): RecurringRule {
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

function openBooks(): { store: SqliteLedgerStore; actor: ActorContext; controller: AppController } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-4b1-"));
  const store = openSqliteLedgerStore(openNodeSqlExecutor(path.join(dir, "ledger.db")));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p", "ws-c"] };
  const stamp = "2026-12-01T00:00:00.000Z";
  must(store.createWorkspace(actor, { id: "ws-p", type: "personal", name: "个人", baseCurrency: "CNY", themeKey: null, defaultAccountId: null, createdAt: stamp, archivedAt: null }));
  must(store.createWorkspace(actor, { id: "ws-c", type: "company", name: "公司", baseCurrency: "CNY", themeKey: null, defaultAccountId: null, createdAt: stamp, archivedAt: null }));
  const rows: AccountDraft[] = [
    account({ id: "cash", workspaceId: "ws-p", name: "现金户", groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 500_000, currency: "CNY", bankPresetCode: "cmb", cardLast4: "1234" }),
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
  const controller = createAppController({
    store,
    logger: logger(),
    gateway: null,
    fx: null,
    chat: createChatWorkspaceStore(),
    actor,
    now: () => NOW,
    requestId: () => `req-${request += 1}`,
    entryId: () => `ent-${entry += 1}`,
  });
  return { store, actor, controller };
}

function form(overrides: Partial<EntryFormInput>): EntryFormInput {
  return {
    kind: "expense",
    description: "午饭",
    txDate: DAY,
    amountText: "10.00",
    paymentAccountId: "cash",
    otherAccountId: "spend",
    ...overrides,
  };
}

function rows(controller: AppController, query: string, filter: StreamFilter) {
  const model = controller.searchLedger(query, filter);
  if (!model.ok) {
    throw new Error(model.message);
  }
  return model.days.flatMap((day) => [...day.rows]);
}

function activity(store: SqliteLedgerStore, actor: ActorContext, workspaceId: string) {
  return must(calculateHistoricalActivity(store, actor, workspaceId, "2026-12"));
}

function yuan(minor: number): string {
  const abs = Math.abs(minor);
  return `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function balance(store: SqliteLedgerStore, actor: ActorContext, accountId: string): number {
  return nativeBalance(must(store.getAccount(actor, accountId)), must(store.listAccountLines(actor, accountId)));
}

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("phase 4b1 daily accounting", () => {
  it("searches, refunds without inflating income, voids once, and blocks a locked period", () => {
    const { store, actor, controller } = openBooks();
    mustPost(controller.postEntryForm(form({ description: "午饭", amountText: "10.00" })));
    mustPost(controller.postEntryForm(form({ description: "咖啡", amountText: "4.00" })));
    mustPost(controller.postEntryForm(form({ kind: "income", description: "工资", amountText: "20.00" })));
    mustPost(controller.postEntryForm(form({ kind: "transfer", description: "转到备用", amountText: "5.00", otherAccountId: "spend" })));
    mustPost(controller.postEntryForm(form({ kind: "lending", description: "借出给朋友", amountText: "30.00", otherAccountId: "recv" })));
    expect(rows(controller, "午饭", "all").map((row) => row.description)).toEqual(["午饭"]);
    expect(rows(controller, "", "expense").map((row) => row.description).sort()).toEqual(["午饭", "咖啡"].sort());
    expect(rows(controller, "", "income").map((row) => row.description)).toEqual(["工资"]);
    expect(rows(controller, "", "transfer").map((row) => row.description)).toEqual(["转到备用"]);
    expect(rows(controller, "", "lending_refund").map((row) => row.description)).toEqual(["借出给朋友"]);
    const lunch = rows(controller, "午饭", "expense")[0];
    if (lunch === undefined) {
      throw new Error("午饭");
    }
    const detail = controller.entryDetail(lunch.entryId);
    if (!detail.ok || detail.suggestion === null) {
      throw new Error("建议");
    }
    expect(detail.suggestion.description).toBe("午饭");
    expect(detail.rateLabel).toBe(detail.lines[0]?.rateLabel);
    mustPost(controller.reviseEntry({ entryId: lunch.entryId, description: "晚饭", categoryId: null }));
    mustPost(controller.restoreSuggestion(lunch.entryId));
    const restored = controller.entryDetail(lunch.entryId);
    if (!restored.ok) {
      throw new Error(restored.message);
    }
    expect(restored.description).toBe("午饭");
    mustPost(controller.refundEntry({ entryId: lunch.entryId, amountText: "3.00" }));
    const report = activity(store, actor, "ws-p");
    expect(report.expenseMinor).toBe(1_400);
    expect(report.netExpenseMinor).toBe(1_100);
    expect(report.incomeMinor).toBe(2_000);
    const coffee = rows(controller, "咖啡", "expense")[0];
    if (coffee === undefined) {
      throw new Error("咖啡");
    }
    mustPost(controller.voidEntry(coffee.entryId));
    const voided = must(store.listEntries(actor, "ws-p")).find((entry) => entry.id === coffee.entryId);
    expect(voided?.approvalStatus).toBe("voided");
    const again = controller.voidEntry(coffee.entryId);
    expect(again.posted).toBe(false);
    expect(again.message).toContain("冲销");
    mustPost(controller.lockCurrentPeriod());
    expect(must(store.isPeriodLocked(actor, "ws-p", "2026-12"))).toBe(true);
    expect(controller.voidEntry(lunch.entryId).posted).toBe(false);
    expect(controller.reviseEntry({ entryId: lunch.entryId, description: "不能改", categoryId: null }).posted).toBe(false);
    expect(activity(store, actor, "ws-p").expenseMinor).toBe(1_000);
  });

  it("matches subscription alerts and locks the company month", () => {
    const { store, actor, controller } = openBooks();
    const trial = rule({ id: "trial", name: "试用订阅", amountMinor: 2_000, trialEndDate: "2026-12-12" });
    const cancel = rule({ id: "cancel", name: "待取消", amountMinor: 3_000, toCancel: true });
    must(store.saveRecurringRule(actor, trial));
    must(store.saveRecurringRule(actor, cancel));
    const personal = controller.personalHub();
    if (!personal.ok) {
      throw new Error(personal.message);
    }
    const due = must(evaluateDueRules([trial, cancel], "2026-12-10"));
    expect(personal.monthlyMinor).toBe(must(monthlyEquivalentMinor(trial, "CNY")) + must(monthlyEquivalentMinor(cancel, "CNY")));
    expect(personal.annualMinor).toBe(must(annualProjectedMinor(trial, "CNY")) + must(annualProjectedMinor(cancel, "CNY")));
    expect(personal.subscriptions.find((item) => item.id === "trial")?.trialEnding).toBe(due.alerts.some((alert) => alert.ruleId === "trial" && alert.code === "trial_ending"));
    expect(personal.subscriptions.find((item) => item.id === "cancel")?.toCancel).toBe(true);
    const preview = controller.requestSwitch("ws-c");
    if (!preview.ok) {
      throw new Error(preview.message);
    }
    const switched = controller.confirmSwitch();
    if (!switched.ok) {
      throw new Error(switched.message);
    }
    mustPost(controller.postEntryForm(form({ description: "办公", amountText: "10.00", paymentAccountId: "co-cash", otherAccountId: "co-spend" })));
    const before = controller.companyHub();
    if (!before.ok) {
      throw new Error(before.message);
    }
    expect(before.missingReceipts).toBe(1);
    expect(before.pendingApprovals).toBe(0);
    const expense = must(store.listEntries(actor, "ws-c")).find((entry) => entry.description === "办公");
    if (expense === undefined) {
      throw new Error("办公");
    }
    must(store.runInTransaction((tx) => {
      tx.updateEntry({ ...expense, approvalStatus: "pending" });
      return ok(true);
    }));
    const pending = controller.companyHub();
    if (!pending.ok) {
      throw new Error(pending.message);
    }
    expect(pending.pendingApprovals).toBe(1);
    expect(pending.missingReceipts).toBe(1);
    mustPost(controller.lockCurrentPeriod());
    expect(must(store.isPeriodLocked(actor, "ws-c", "2026-12"))).toBe(true);
    const locked = controller.companyHub();
    if (!locked.ok) {
      throw new Error(locked.message);
    }
    expect(locked.periodLocked).toBe(true);
  });

  it("locks a cross-currency rate and keeps lending out of monthly spend", () => {
    const { store, actor, controller } = openBooks();
    const expected = must(inferExchangeRateE6(1_000, "JPY", 5_000, "CNY"));
    const preview = controller.previewRate({
      kind: "expense",
      amountText: "1000",
      settledText: "50.00",
      paymentAccountId: "cash",
      otherAccountId: "jpy-spend",
    });
    if (!preview.ok || preview.rateE6 === null) {
      throw new Error("汇率");
    }
    expect(preview.rateE6).toBe(expected);
    mustPost(controller.postEntryForm(form({
      description: "日元餐",
      amountText: "1000",
      settledText: "50.00",
      otherAccountId: "jpy-spend",
    })));
    const posted = rows(controller, "日元餐", "expense")[0];
    if (posted === undefined) {
      throw new Error("日元餐");
    }
    const detail = controller.entryDetail(posted.entryId);
    if (!detail.ok) {
      throw new Error(detail.message);
    }
    expect(detail.lines.find((line) => line.currency === "JPY")?.rateE6).toBe(expected);
    expect(detail.lines.find((line) => line.currency === "JPY")?.rateLabel).toBe(preview.rateLabel);
    const before = activity(store, actor, "ws-p").expenseMinor;
    mustPost(controller.postEntryForm(form({ description: "出租车", amountText: "12.00" })));
    const mid = activity(store, actor, "ws-p").expenseMinor;
    expect(mid).toBe(before + 1_200);
    mustPost(controller.postEntryForm(form({ kind: "lending", description: "借出备用", amountText: "30.00", otherAccountId: "recv" })));
    expect(activity(store, actor, "ws-p").expenseMinor).toBe(mid);
  });

  it("updates net worth, reconciles without spend, and matches card subscriptions", () => {
    const { store, actor, controller } = openBooks();
    const bound = rule({ id: "card-sub", name: "绑卡订阅", amountMinor: 1_500 });
    must(store.saveRecurringRule(actor, bound));
    const before = must(calculateAssets(store, actor, "ws-p")).netWorthMinor;
    mustPost(controller.setAccountInNetWorth("cash", false));
    expect(must(calculateAssets(store, actor, "ws-p")).netWorthMinor).toBeLessThan(before);
    mustPost(controller.setAccountInNetWorth("cash", true));
    expect(must(calculateAssets(store, actor, "ws-p")).netWorthMinor).toBe(before);
    const target = balance(store, actor, "cash") + 500;
    const spent = activity(store, actor, "ws-p").expenseMinor;
    mustPost(controller.calibrateAccount({ accountId: "cash", amountText: yuan(target) }));
    expect(balance(store, actor, "cash")).toBe(target);
    expect(activity(store, actor, "ws-p").expenseMinor).toBe(spent);
    mustPost(controller.calibrateAccount({ accountId: "gold", amountText: "80.00" }));
    expect(balance(store, actor, "gold")).toBe(8_000);
    const detail = controller.accountDetail("cash");
    if (!detail.ok) {
      throw new Error(detail.message);
    }
    expect(detail.subscriptionMonthlyMinor).toBe(must(monthlyEquivalentMinor(bound, "CNY")));
    expect(detail.subscriptions[0]?.monthlyMinor).toBe(detail.subscriptionMonthlyMinor);
  });

  it("repays and writes off a loan, then settles selected advances together", () => {
    const { store, actor, controller } = openBooks();
    mustPost(controller.postEntryForm(form({ kind: "lending", description: "借出甲", amountText: "100.00", otherAccountId: "recv" })));
    const loan = controller.lendingBoard();
    if (!loan.ok) {
      throw new Error(loan.message);
    }
    const row = loan.loans.find((item) => item.description === "借出甲");
    if (row === undefined) {
      throw new Error("借出甲");
    }
    expect(row.openMinor).toBe(10_000);
    mustPost(controller.repayLoan({ entryId: row.entryId, amountText: "40.00", cashAccountId: "cash" }));
    const repaid = controller.lendingBoard();
    if (!repaid.ok) {
      throw new Error(repaid.message);
    }
    expect(repaid.loans.find((item) => item.entryId === row.entryId)?.openMinor).toBe(6_000);
    const worth = must(calculateAssets(store, actor, "ws-p")).netWorthMinor;
    mustPost(controller.writeOffLoan({ entryId: row.entryId, amountText: "60.00" }));
    expect(must(calculateAssets(store, actor, "ws-p")).netWorthMinor).toBe(worth - 6_000);
    const preview = controller.requestSwitch("ws-c");
    if (!preview.ok) {
      throw new Error(preview.message);
    }
    const switched = controller.confirmSwitch();
    if (!switched.ok) {
      throw new Error(switched.message);
    }
    for (const description of ["垫付甲", "垫付乙"]) {
      mustPost(controller.confirmInvoice({
        description,
        txDate: DAY,
        paymentAccountId: "co-cash",
        categoryAccountId: "co-spend",
        amountMinor: 113,
        netMinor: 100,
        taxMinor: 13,
        grossMinor: 113,
        linkPersonalAdvance: true,
        cardId: description,
      }));
    }
    const board = controller.lendingBoard();
    if (!board.ok) {
      throw new Error(board.message);
    }
    expect(board.advances.length).toBe(2);
    expect(balance(store, actor, "recv")).toBe(226);
    expect(balance(store, actor, "co-pay")).toBe(226);
    mustPost(controller.settleAdvances({ personalEntryIds: board.advances.map((item) => item.personalEntryId) }));
    expect(balance(store, actor, "recv")).toBe(0);
    expect(balance(store, actor, "co-pay")).toBe(0);
    const cleared = controller.lendingBoard();
    if (!cleared.ok) {
      throw new Error(cleared.message);
    }
    expect(cleared.advances.length).toBe(0);
  });
});
