import {
  addMinor,
  categoryIdForEntry,
  calculateHistoricalActivity,
  evaluateDueRules,
  lockAccrualPeriod,
  nativeBalance,
  personalPeriodShortTitle,
  personalPeriodTitle,
  projectRecurring,
  selectionFor,
  subtractMinor,
  summarizePersonalPeriod,
  type ActorContext,
  type AppLogger,
  type PeriodFlow,
  type PersonalPeriodSelection,
  type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { commandOf, financeDay } from "./controllerSupport";
import { notPosted, postedOutcome, type PostOutcome } from "./invoicePost";
import type { CompanyHubModel, PersonalHubModel } from "../ui/model/dailyModels";
import type { ScreenFailure } from "../ui/model/core5Models";

interface HubEnv {
  readonly store: AppLedger;
  readonly actor: ActorContext;
  readonly logger: AppLogger;
  readonly requestId: string;
  readonly nowIso: string;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function personalFlows(env: HubEnv, workspaceId: string): PeriodFlow[] | ScreenFailure {
  const entries = env.store.listEntries(env.actor, workspaceId);
  if (!entries.ok) {
    return fail(env.requestId, entries.error.message);
  }
  const flows: PeriodFlow[] = [];
  for (const entry of entries.value) {
    const lines = env.store.listEntryLines(env.actor, entry.id);
    if (!lines.ok) {
      return fail(env.requestId, lines.error.message);
    }
    let debitBaseMinor = 0;
    for (const line of lines.value) {
      if (line.direction === "debit") {
        debitBaseMinor = addMinor(debitBaseMinor, line.baseAmountMinor);
      }
    }
    flows.push({
      accrualPeriod: entry.accrualPeriod,
      txDate: entry.txDate,
      entryKind: entry.entryKind,
      approvalStatus: entry.approvalStatus,
      source: entry.source,
      categoryId: categoryIdForEntry(entry, entries.value),
      categoryKind: entry.categoryKind,
      debitBaseMinor,
    });
  }
  return flows;
}

export function readPersonalHub(env: HubEnv, workspace: Workspace, selection?: PersonalPeriodSelection): PersonalHubModel | ScreenFailure {
  const today = financeDay(env.nowIso, "personal");
  const applied = selection ?? selectionFor(today, "month");
  const flows = personalFlows(env, workspace.id);
  if (!Array.isArray(flows)) {
    return flows;
  }
  const summary = summarizePersonalPeriod(flows, applied);
  const listed = env.store.listCategories(env.actor, workspace.id);
  const names = new Map(listed.ok ? listed.value.map((category) => [category.id, category.name]) : []);
  const rules = env.store.listRecurringRules(env.actor, workspace.id);
  if (!rules.ok) {
    return fail(env.requestId, rules.error.message);
  }
  const subs = rules.value.filter((rule) => rule.ruleKind === "subscription" && rule.status === "active");
  const due = evaluateDueRules(subs, today);
  if (!due.ok) {
    return fail(env.requestId, due.error.message);
  }
  const trials = new Set(due.value.alerts.filter((alert) => alert.code === "trial_ending").map((alert) => alert.ruleId));
  let monthlyMinor = 0;
  let annualMinor = 0;
  const subscriptions = [];
  for (const rule of subs) {
    const projection = projectRecurring(rule, workspace.baseCurrency);
    if (!projection.ok) return fail(env.requestId, projection.error.message);
    const { monthlyEquivalentMinor, annualProjectedMinor } = projection.value;
    monthlyMinor = addMinor(monthlyMinor, monthlyEquivalentMinor);
    annualMinor = addMinor(annualMinor, annualProjectedMinor);
    subscriptions.push({
      id: rule.id,
      name: rule.name,
      monthlyMinor: monthlyEquivalentMinor,
      annualMinor: annualProjectedMinor,
      ...(rule.currency !== workspace.baseCurrency ? { originalCharge: { amountMinor: rule.amountMinor, currency: rule.currency } } : {}),
      trialEnding: trials.has(rule.id),
      toCancel: rule.toCancel,
    });
  }
  return {
    ok: true,
    currency: workspace.baseCurrency,
    today,
    selection: applied,
    periodTitle: personalPeriodTitle(applied),
    periodShortTitle: personalPeriodShortTitle(applied),
    expenseMinor: summary.expenseMinor,
    netExpenseMinor: summary.netExpenseMinor,
    incomeMinor: summary.incomeMinor,
    categories: summary.categories.map((row) => ({
      categoryId: row.categoryId,
      name: row.categoryId.length === 0 ? "未分类" : names.get(row.categoryId) ?? row.categoryId,
      amountMinor: row.amountMinor,
      shareBps: row.shareBps,
      percent: row.percent,
    })),
    monthlyMinor,
    annualMinor,
    ...(subscriptions.some(row => row.originalCharge) ? { subscriptionEstimate: true as const } : {}),
    subscriptions,
  };
}

export function readCompanyHub(env: HubEnv, workspace: Workspace): CompanyHubModel | ScreenFailure {
  const period = env.nowIso.slice(0, 7);
  const activity = calculateHistoricalActivity(env.store, env.actor, workspace.id, period);
  if (!activity.ok) {
    return fail(env.requestId, activity.error.message);
  }
  const entries = env.store.listEntries(env.actor, workspace.id);
  if (!entries.ok) {
    return fail(env.requestId, entries.error.message);
  }
  const attached = env.store.listAttachmentEntryIds(env.actor, workspace.id);
  if (!attached.ok) {
    return fail(env.requestId, attached.error.message);
  }
  const accounts = env.store.listAccounts(env.actor, workspace.id);
  if (!accounts.ok) {
    return fail(env.requestId, accounts.error.message);
  }
  const locked = env.store.isPeriodLocked(env.actor, workspace.id, period);
  if (!locked.ok) {
    return fail(env.requestId, locked.error.message);
  }
  const files = new Set(attached.value);
  let missingReceipts = 0;
  let pendingApprovals = 0;
  for (const entry of entries.value) {
    if (entry.approvalStatus === "pending") {
      pendingApprovals += 1;
    }
    if (entry.categoryKind === "expense" && entry.entryKind !== "refund" && entry.entryKind !== "void" && entry.approvalStatus !== "voided" && !files.has(entry.id)) {
      missingReceipts += 1;
    }
  }
  const openItems = [];
  for (const account of accounts.value) {
    if (account.archivedAt !== null || (account.groupKind !== "receivable" && account.groupKind !== "liability")) {
      continue;
    }
    const lines = env.store.listAccountLines(env.actor, account.id);
    if (!lines.ok) {
      return fail(env.requestId, lines.error.message);
    }
    const amountMinor = nativeBalance(account, lines.value);
    if (amountMinor === 0) {
      continue;
    }
    openItems.push({
      id: account.id,
      title: account.name,
      amountMinor,
      kind: account.groupKind === "receivable" ? "receivable" as const : "payable" as const,
    });
  }
  return {
    ok: true,
    currency: workspace.baseCurrency,
    incomeMinor: activity.value.incomeMinor,
    expenseMinor: activity.value.expenseMinor,
    profitMinor: subtractMinor(activity.value.incomeMinor, activity.value.netExpenseMinor),
    missingReceipts,
    pendingApprovals,
    openItems,
    period,
    periodLocked: locked.value,
  };
}

export function lockCurrentPeriod(env: HubEnv, workspace: Workspace): PostOutcome {
  const period = env.nowIso.slice(0, 7);
  const locked = lockAccrualPeriod(
    env.store,
    commandOf(env.actor, env.logger, env.requestId, env.nowIso),
    workspace.id,
    period,
  );
  if (!locked.ok) {
    return notPosted(env.requestId, locked.error.reasonCode, locked.error.message);
  }
  return postedOutcome(env.requestId, "本月已封账");
}
