import { expect, it } from "vitest";
import { ok, type JournalEntry, type JournalLine } from "@flowbook/core";
import { readAssistantFinance } from "../src/composition/assistantFinanceRead";
import { account, must, openBooks, rule } from "./dailyBooksFixture";

const end = "2026-12-31";
const start = "2026-12-01";

function oracle() {
  const { store, actor } = openBooks();
  const workspace = must(store.getWorkspace(actor, "ws-p"));
  // Account A's opening value includes the preceding month's expense.
  for (const [id, name, openingBalanceMinor] of [
    ["oracle-a", "青禾银行 1307", 105031],
    ["oracle-b", "青禾银行 5801", 20000],
  ] as const) {
    must(store.createAccount(actor, account({ id, name, openingBalanceMinor, workspaceId: workspace.id,
      currency: "CNY", groupKind: "liquid", includeInNetWorth: true })));
  }
  for (const [id, name] of [["dining", "餐饮"], ["travel", "交通"]] as const) {
    must(store.saveCategory(actor, { id, name, iconKey: null, archivedAt: null, workspaceId: workspace.id, kind: "expense" }));
  }
  function entry(id: string, date: string, direction: JournalLine["direction"], amount: number, from: string, to: string,
    flags: Partial<JournalEntry> = {}) {
    must(store.runInTransaction(tx => {
      tx.insertEntry({ id, txDate: date, accrualPeriod: date.slice(0, 7), workspaceId: workspace.id, description: id,
        entryKind: "standard", approvalStatus: "posted", categoryId: null, categoryKind: "expense", source: null,
        importFingerprint: null, parentEntryId: null, linkedEntryId: null, lockedAt: null, createdBy: actor.userId, approvedBy: actor.userId, ...flags });
      tx.insertLine({ id: id + "-a", entryId: id, accountId: from, amountMinor: amount, currency: "CNY",
        direction, exchangeRateE6: 1000000, baseAmountMinor: amount, taxAmountMinor: null, taxRateBps: null });
      tx.insertLine({ id: id + "-b", entryId: id, accountId: to, amountMinor: amount, currency: "CNY",
        direction: direction === "debit" ? "credit" : "debit", exchangeRateE6: 1000000, baseAmountMinor: amount, taxAmountMinor: null, taxRateBps: null });
      return ok(true);
    }));
  }
  entry("previous", "2026-11-30", "credit", 5031, "oracle-a", "spend", { categoryId: "dining" });
  entry("dining-entry", "2026-12-01", "credit", 7999, "oracle-a", "spend", { categoryId: "dining" });
  entry("travel-entry", "2026-12-02", "credit", 1307, "oracle-b", "spend", { categoryId: "travel" });
  entry("refund", "2026-12-03", "debit", 1998, "oracle-a", "spend", { entryKind: "refund", parentEntryId: "dining-entry" });
  entry("transfer", "2026-12-04", "credit", 50000, "oracle-a", "oracle-b", { entryKind: "transfer", categoryKind: null });
  entry("salary", "2026-12-05", "debit", 250000, "oracle-b", "spend", { categoryKind: "income" });
  entry("travel-month-end", end, "credit", 1801, "oracle-a", "spend", { categoryId: "travel" });
  entry("future", "2027-01-01", "credit", 10001, "oracle-a", "spend", { categoryId: "travel" });
  entry("voided", end, "credit", 3000, "oracle-a", "spend", { approvalStatus: "voided", categoryId: "dining" });
  entry("void", end, "debit", 3000, "oracle-a", "spend", { entryKind: "void", parentEntryId: "voided", categoryId: "dining" });
  return { store, actor, workspace, today: end };
}

it("matches the independent account and bill oracle to every minor unit and excludes next-month data", () => {
  const env = oracle();
  const before = must(env.store.listEntries(env.actor, env.workspace.id));
  const balances = readAssistantFinance(env, { kind: "balances", accountIds: ["oracle-a", "oracle-b"] });
  expect(balances).toMatchObject({
    kind: "balances", asOf: end, groups: [{ currency: "CNY", amountMinor: 360891 }],
    rows: [{ id: "oracle-a", amountMinor: 42198 }, { id: "oracle-b", amountMinor: 318693 }],
  });
  const bills = readAssistantFinance(env, { kind: "bills", start, end });
  expect(bills).toMatchObject({
    kind: "bills", start, end, currency: "CNY", expenseMinor: 11107, refundMinor: 1998, netExpenseMinor: 9109, incomeMinor: 250000,
    categories: [{ name: "餐饮", amountMinor: 6001 }, { name: "交通", amountMinor: 3108 }],
  });
  expect(readAssistantFinance(env, { kind: "bills", start, end, categoryId: "travel" })).toMatchObject({ netExpenseMinor: 3108 });
  expect(readAssistantFinance(env, { kind: "bills", start: "2026-11-01", end: "2026-11-30" })).toMatchObject({ netExpenseMinor: 5031 });
  expect(readAssistantFinance(env, { kind: "bills", start, end, accountIds: ["oracle-b"] })).toMatchObject({
    netExpenseMinor: 1307, incomeMinor: 250000,
  });
  expect(must(env.store.listEntries(env.actor, env.workspace.id))).toEqual(before);
});

it("groups balances by native currency and rejects a reference from the company ledger", () => {
  const env = oracle();
  must(env.store.createAccount(env.actor, account({ id: "oracle-hkd", name: "港币", workspaceId: env.workspace.id,
    currency: "HKD", groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 25200 })));
  expect(readAssistantFinance(env, { kind: "balances", accountIds: ["oracle-a", "oracle-b", "oracle-hkd"] })).toMatchObject({
    groups: [{ currency: "CNY", amountMinor: 360891 }, { currency: "HKD", amountMinor: 25200 }],
  });
  expect(readAssistantFinance(env, { kind: "balances", accountIds: ["co-cash"] })).toMatchObject({ kind: "unavailable" });
  const other = must(env.store.getWorkspace(env.actor, "ws-c"));
  expect(readAssistantFinance({ ...env, workspace: other }, { kind: "balances" })).toMatchObject({ kind: "unavailable" });
});

it("separates subscription price, monthly estimate, projected charges and previous actual price without inventing rates", () => {
  const env = oracle();
  for (const input of [
    rule({ id: "foreign", name: "外币服务", amountMinor: 10000, currency: "USD", billingCycle: "yearly",
      nextRunDate: "2027-02-28", lastActualAmountMinor: 9000, accountId: "oracle-a" }),
    rule({ id: "domestic", name: "本币服务", amountMinor: 1200, nextRunDate: "2027-01-31", accountId: "oracle-b" }),
    rule({ id: "paused", name: "已暂停", amountMinor: 500, status: "paused", nextRunDate: "2027-02-01", accountId: "oracle-b" }),
  ]) must(env.store.saveRecurringRule(env.actor, input));
  const result = readAssistantFinance(env, { kind: "subscriptions", start: "2027-02-01", end: "2027-02-28" });
  expect(result).toMatchObject({ kind: "subscriptions", rows: [
    { id: "domestic", amountMinor: 1200, currency: "CNY", dueMinor: 1200, dueDates: ["2027-02-28"] },
    { id: "foreign", amountMinor: 10000, amountLastRecordedMinor: 9000, currency: "USD",
      monthlyMinor: 833, dueMinor: 10000, converted: null },
  ] });
  expect(must(env.store.listRecurringRules(env.actor, env.workspace.id))).toHaveLength(3);
});


it("counts explicitly selected personal payment accounts excluded from net assets", () => {
  const env = oracle();
  const backup = must(env.store.getAccount(env.actor, "oracle-b"));
  must(env.store.runInTransaction(tx => {
    tx.updateAccount({ ...backup, includeInNetWorth: false });
    return ok(true);
  }));
  expect(readAssistantFinance(env, { kind: "bills", start, end, accountIds: [backup.id] })).toMatchObject({
    expenseMinor: 1307, netExpenseMinor: 1307, incomeMinor: 250000,
  });
});

it("separates recurring forecast, conditional renewals and whole-match annual projections", () => {
  const env = oracle();
  must(env.store.saveRecurringRule(env.actor, rule({ id: "catalog-month", name: "月付", amountMinor: 1999,
    nextRunDate: "2027-03-01", billingCycle: "monthly", autoRenew: true })));
  must(env.store.saveRecurringRule(env.actor, rule({ id: "catalog-year", name: "年付", amountMinor: 10001,
    nextRunDate: "2027-02-04", billingCycle: "yearly", autoRenew: false })));
  expect(readAssistantFinance(env, { kind: "subscriptions", start: "2027-02-01", end: "2027-02-28" })).toMatchObject({
    totals: [{ currency: "CNY", monthlyMinor: 2832, annualMinor: 33989, dueMinor: 0, conditionalDueMinor: 10001 }],
    rows: expect.arrayContaining([expect.objectContaining({ id: "catalog-month", nextRunDate: "2027-03-01", dueMinor: 0 }),
      expect.objectContaining({ id: "catalog-year", nextRunDate: "2027-02-04", conditional: true })]),
  });
});
