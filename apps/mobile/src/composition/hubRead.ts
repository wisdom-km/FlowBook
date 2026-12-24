import {
  addMinor,
  annualProjectedMinor,
  calculateHistoricalActivity,
  evaluateDueRules,
  lockAccrualPeriod,
  monthlyEquivalentMinor,
  nativeBalance,
  subtractMinor,
  type ActorContext,
  type AppLogger,
  type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { commandOf } from "./controllerSupport";
import type { PostOutcome } from "./invoicePost";
import { notPosted } from "./invoicePost";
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

export function readPersonalHub(env: HubEnv, workspace: Workspace): PersonalHubModel | ScreenFailure {
  const period = env.nowIso.slice(0, 7);
  const activity = calculateHistoricalActivity(env.store, env.actor, workspace.id, period);
  if (!activity.ok) {
    return fail(env.requestId, activity.error.message);
  }
  const rules = env.store.listRecurringRules(env.actor, workspace.id);
  if (!rules.ok) {
    return fail(env.requestId, rules.error.message);
  }
  const subs = rules.value.filter((rule) => rule.ruleKind === "subscription" && rule.status === "active");
  const due = evaluateDueRules(subs, env.nowIso.slice(0, 10));
  if (!due.ok) {
    return fail(env.requestId, due.error.message);
  }
  const trials = new Set(due.value.alerts.filter((alert) => alert.code === "trial_ending").map((alert) => alert.ruleId));
  let monthlyMinor = 0;
  let annualMinor = 0;
  const subscriptions = [];
  for (const rule of subs) {
    const monthly = monthlyEquivalentMinor(rule, workspace.baseCurrency);
    const annual = annualProjectedMinor(rule, workspace.baseCurrency);
    if (!monthly.ok) {
      return fail(env.requestId, monthly.error.message);
    }
    if (!annual.ok) {
      return fail(env.requestId, annual.error.message);
    }
    monthlyMinor = addMinor(monthlyMinor, monthly.value);
    annualMinor = addMinor(annualMinor, annual.value);
    subscriptions.push({
      id: rule.id,
      name: rule.name,
      monthlyMinor: monthly.value,
      annualMinor: annual.value,
      trialEnding: trials.has(rule.id),
      toCancel: rule.toCancel,
    });
  }
  return {
    ok: true,
    currency: workspace.baseCurrency,
    expenseMinor: activity.value.expenseMinor,
    netExpenseMinor: activity.value.netExpenseMinor,
    incomeMinor: activity.value.incomeMinor,
    monthlyMinor,
    annualMinor,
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
    if (entry.categoryKind === "expense" && entry.approvalStatus !== "voided" && !files.has(entry.id)) {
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
  return {
    ok: true,
    posted: true,
    requestId: env.requestId,
    reasonCode: null,
    message: "本月已封账",
    netWorthMinor: null,
    liquidMinor: null,
    valuationMinor: null,
    receivableMinor: null,
    liabilityMinor: null,
  };
}
