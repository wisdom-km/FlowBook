import {
  addMinor, advanceNextRunDate, categoryIdForEntry, convertMinor, dayDistance, nativeBalance,
  parseIsoDate, projectRecurring, subtractMinor, summarizePersonalPeriod,
  type Account, type ActorContext, type CurrencyCode, type JournalEntry, type JournalLine, type PeriodFlow,
  type RecurringRule, type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";

type AccountFilter = {
  readonly accountIds?: readonly string[];
  readonly currency?: CurrencyCode;
  readonly page?: number;
};
type Range = { readonly start: string; readonly end: string };

export type AssistantFinanceQuery =
  | ({ readonly kind: "balances" } & AccountFilter)
  | ({ readonly kind: "bills"; readonly categoryId?: string } & AccountFilter & Range)
  | ({ readonly kind: "subscriptions"; readonly name?: string } & AccountFilter & Range);

interface FinanceEnv {
  readonly store: AppLedger;
  readonly actor: ActorContext;
  readonly workspace: Workspace;
  readonly today: string;
}

const PAGE_SIZE = 8;
const unavailable = { kind: "unavailable" } as const;
const posted = (entry: JournalEntry) => entry.approvalStatus === "posted" || entry.approvalStatus === "approved";
const inRange = (date: string, range: Range) => date >= range.start && date <= range.end;

function validRange(range: Range): boolean {
  const days = dayDistance(range.start, range.end);
  return days.ok && days.value >= 0 && days.value <= 366;
}

function pageOf<T>(values: readonly T[], page: number) {
  return { rows: values.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), count: values.length, page, pageSize: PAGE_SIZE };
}

function selectAccounts(accounts: readonly Account[], requested?: readonly string[]) {
  const visible = accounts.filter(account => account.archivedAt === null);
  if (requested === undefined) return visible;
  const ids = new Set(requested);
  if (!ids.size || ids.size > 32 || ids.size !== requested.length) return null;
  const selected = visible.filter(account => ids.has(account.id));
  return selected.length === ids.size ? selected : null;
}

function balances(env: FinanceEnv, accounts: readonly Account[], query: Extract<AssistantFinanceQuery, { kind: "balances" }>, page: number) {
  const { actor, store, workspace, today } = env;
  const entries = store.listEntries(actor, workspace.id);
  if (!entries.ok) return unavailable;
  // Keep both sides of a reversal for balances. The reversal may be after the indicated day.
  const allowed = new Set(entries.value.filter(entry =>
    entry.txDate <= today && (posted(entry) || entry.approvalStatus === "voided")).map(entry => entry.id));
  const groups = new Map<CurrencyCode, number>();
  const rows = [];
  for (const account of accounts) {
    if (query.currency && query.currency !== account.currency) continue;
    if (!query.accountIds && !account.includeInNetWorth) continue;
    const lines = store.listAccountLines(actor, account.id);
    if (!lines.ok) return unavailable;
    const amountMinor = nativeBalance(account, lines.value.filter(line => allowed.has(line.entryId)));
    rows.push({ id: account.id, name: account.name, currency: account.currency, amountMinor, groupKind: account.groupKind });
    const groupAmount = account.groupKind === "liability" ? subtractMinor(0, amountMinor) : amountMinor;
    groups.set(account.currency, addMinor(groups.get(account.currency) ?? 0, groupAmount));
  }
  return { kind: "balances" as const, asOf: today, liabilitiesOnly: rows.length > 0 && rows.every(row => row.groupKind === "liability"),
    includesDebt: rows.some(row => row.groupKind === "liability"), ...pageOf(rows, page),
    groups: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amountMinor]) => ({ currency, amountMinor })) };
}

function billDetails(lines: readonly JournalLine[], cashIds: ReadonlySet<string>, query: AccountFilter, entry: JournalEntry) {
  const direction = entry.entryKind === "refund" || entry.categoryKind === "income" ? "debit" : "credit";
  const cash = lines.filter(line => cashIds.has(line.accountId) && (entry.entryKind === "transfer" || line.direction === direction));
  const selected = query.accountIds ? cash.filter(line => query.accountIds!.includes(line.accountId)) : cash;
  if (query.accountIds && selected.length === 0) return null;
  if (query.currency && (selected.length === 0 || selected.some(line => line.currency !== query.currency))) return null;
  const baseMinor = (query.accountIds && entry.entryKind !== "transfer" ? selected : lines.filter(line => line.direction === "debit"))
    .reduce((sum, line) => addMinor(sum, line.baseAmountMinor), 0);
  return { baseMinor, native: selected.length === 1 ? { currency: selected[0]!.currency, amountMinor: selected[0]!.amountMinor } : null };
}

function bills(env: FinanceEnv, accounts: readonly Account[], query: Extract<AssistantFinanceQuery, { kind: "bills" }>, page: number) {
  const { actor, store, workspace, today } = env;
  const entries = store.listEntries(actor, workspace.id);
  const categories = store.listCategories(actor, workspace.id);
  if (!entries.ok || !categories.ok || (query.categoryId && !categories.value.some(row => row.id === query.categoryId))) return unavailable;
  const end = query.end > today ? today : query.end;
  const range = { start: query.start, end };
  const names = new Map(categories.value.map(row => [row.id, row.name]));
  const cashIds = new Set(accounts.filter(account => (account.includeInNetWorth || query.accountIds?.includes(account.id)) &&
    (account.groupKind === "liquid" || account.groupKind === "liability"))
    .map(account => account.id));
  const flows: PeriodFlow[] = [];
  const rows = [];
  for (const entry of entries.value) {
    if (!posted(entry) || entry.entryKind === "void" || !inRange(entry.txDate, range)) continue;
    const categoryId = categoryIdForEntry(entry, entries.value);
    if (query.categoryId && categoryId !== query.categoryId) continue;
    const lines = store.listEntryLines(actor, entry.id);
    if (!lines.ok) return unavailable;
    const amounts = billDetails(lines.value, cashIds, query, entry);
    if (!amounts) continue;
    flows.push({ ...entry, categoryId, debitBaseMinor: amounts.baseMinor });
    rows.push({ id: entry.id, date: entry.txDate, title: entry.description, entryKind: entry.entryKind, ...amounts });
  }
  const summary = summarizePersonalPeriod(flows, { mode: "custom_range", year: 0, month: 0, quarter: 0,
    startDate: range.start, endDate: range.end });
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return { kind: "bills" as const, ...range, ...pageOf(rows, page), ...summary, currency: workspace.baseCurrency, category: query.categoryId ? names.get(query.categoryId) : undefined,
    accountNames: query.accountIds ? accounts.map(account => account.name) : undefined,
    refundMinor: subtractMinor(summary.expenseMinor, summary.netExpenseMinor),
    categories: summary.categories.map(row => ({ ...row, name: names.get(row.categoryId) ?? "未分类" })) };
}

function dueDates(rule: RecurringRule, range: Range): readonly string[] | null {
  const anchor = parseIsoDate(rule.nextRunDate);
  if (!anchor.ok) return null;
  const dates: string[] = [];
  let next = rule.nextRunDate;
  // A stale rule can be old. Refuse an excessive span instead of reporting a partial zero.
  for (let steps = 0; next <= range.end; steps++) {
    if (steps >= 2000) return null;
    if (next >= range.start) dates.push(next);
    const advanced = advanceNextRunDate(next, rule.billingCycle, rule.intervalDays, anchor.value.day);
    if (!advanced.ok || advanced.value <= next) return null;
    next = advanced.value;
  }
  return dates;
}

function subscriptions(env: FinanceEnv, accounts: readonly Account[], query: Extract<AssistantFinanceQuery, { kind: "subscriptions" }>, page: number) {
  const { actor, store, workspace, today } = env;
  const rules = store.listRecurringRules(actor, workspace.id);
  if (!rules.ok) return unavailable;
  const accountIds = new Set(accounts.map(account => account.id));
  const rows = [];
  const totals = new Map<CurrencyCode, { currency: CurrencyCode; monthlyMinor: number; annualMinor: number; dueMinor: number; conditionalDueMinor: number }>();
  const matching = rules.value.filter(rule => rule.ruleKind === "subscription" && rule.status === "active" && accountIds.has(rule.accountId) &&
    (!query.currency || query.currency === rule.currency) && (!query.name || query.name === rule.name));
  for (const rule of matching) {
    const dates = dueDates(rule, query);
    const monthly = projectRecurring(rule, rule.currency);
    if (!dates || !monthly.ok) return unavailable;
    const dueMinor = dates.reduce(total => addMinor(total, rule.amountMinor), 0);
    let converted = null;
    if (rule.currency !== workspace.baseCurrency) {
      const rate = store.findFxRate(actor, workspace.id, rule.currency, workspace.baseCurrency, today);
      if (rate.ok && rate.value && rate.value.source !== "fallback") {
        converted = { currency: workspace.baseCurrency, source: rate.value.source, date: today,
          monthlyMinor: convertMinor(monthly.value.monthlyEquivalentMinor, rate.value.rateE6, rule.currency, workspace.baseCurrency),
          dueMinor: convertMinor(dueMinor, rate.value.rateE6, rule.currency, workspace.baseCurrency) };
      }
    }
    const conditional = !rule.autoRenew || rule.toCancel;
    const total = totals.get(rule.currency) ?? { currency: rule.currency, monthlyMinor: 0, annualMinor: 0, dueMinor: 0, conditionalDueMinor: 0 };
    total.monthlyMinor = addMinor(total.monthlyMinor, monthly.value.monthlyEquivalentMinor);
    total.annualMinor = addMinor(total.annualMinor, monthly.value.annualProjectedMinor);
    if (conditional) total.conditionalDueMinor = addMinor(total.conditionalDueMinor, dueMinor);
    else total.dueMinor = addMinor(total.dueMinor, dueMinor);
    totals.set(rule.currency, total);
    rows.push({ id: rule.id, name: rule.name, nextRunDate: rule.nextRunDate, conditional, billingCycle: rule.billingCycle, currency: rule.currency, amountMinor: rule.amountMinor,
      monthlyMinor: monthly.value.monthlyEquivalentMinor, annualMinor: monthly.value.annualProjectedMinor, dueMinor, dueDates: dates, amountLastRecordedMinor: rule.lastActualAmountMinor,
      trialEndDate: rule.trialEndDate, toCancel: rule.toCancel, autoRenew: rule.autoRenew, converted });
  }
  rows.sort((a, b) => (a.dueDates[0] ?? "").localeCompare(b.dueDates[0] ?? "") || a.id.localeCompare(b.id));
  return { kind: "subscriptions" as const, totals: [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency)), start: query.start, end: query.end, ...pageOf(rows, page) };
}

export function readAssistantFinance(env: FinanceEnv, query: AssistantFinanceQuery) {
  const { actor, store, workspace, today } = env;
  if (workspace.type !== "personal" || !actor.authorizedWorkspaceIds.includes(workspace.id) || !parseIsoDate(today).ok) return unavailable;
  const verified = store.getWorkspace(actor, workspace.id);
  if (!verified.ok || verified.value.type !== "personal" || verified.value.archivedAt !== null) return unavailable;
  const page = query.page ?? 1;
  if (!Number.isSafeInteger(page) || page < 1 || page > 10_000) return unavailable;
  if (query.kind !== "balances" && !validRange(query)) return unavailable;
  if (query.kind === "bills" && query.start > today) return unavailable;
  const accounts = store.listAccounts(actor, workspace.id);
  if (!accounts.ok) return unavailable;
  const selected = selectAccounts(accounts.value, query.accountIds);
  if (!selected) return unavailable;
  if (query.kind === "balances") return balances(env, selected, query, page);
  if (query.kind === "bills") return bills(env, selected, query, page);
  return subscriptions(env, selected, query, page);
}
