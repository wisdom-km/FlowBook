import {
  correctOpeningBalance,
  crossRateE6,
  minorScale,
  monthlyEquivalentMinor,
  nativeBalance,
  reconcileBalance,
  setIncludeInNetWorth,
  subscriptionsByAccount,
  updateValuationBalance,
  type ActorContext,
  type AppLogger,
  type DomainError,
  type Result,
  type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { commandOf, financeDay } from "./controllerSupport";
import { notPosted, postedOutcome, type PostOutcome } from "./invoicePost";
import { parseMinor } from "./manualEntry";
import type { AccountAction, AccountDetailModel } from "../ui/model/dailyModels";
import type { ScreenFailure } from "../ui/model/core5Models";

interface AccountEnv {
  readonly store: AppLedger;
  readonly actor: ActorContext;
  readonly logger: AppLogger;
  readonly requestId: string;
  readonly nowIso: string;
  readonly entryId: () => string;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function actionOf(groupKind: AccountDetailModel["groupKind"]): AccountAction {
  if (groupKind === "valuation") {
    return "valuation";
  }
  if (groupKind === "liquid") {
    return "reconcile";
  }
  return "opening";
}

export function readAccountDetail(env: AccountEnv, workspace: Workspace, accountId: string): AccountDetailModel | ScreenFailure {
  const profile = env.store.readAccountProfile(env.actor, accountId);
  if (!profile.ok) {
    return fail(env.requestId, profile.error.message);
  }
  if (profile.value.archivedAt !== null) {
    return fail(env.requestId, "这个账户已归档。");
  }
  const account = env.store.getAccount(env.actor, accountId);
  if (!account.ok) {
    return fail(env.requestId, account.error.message);
  }
  if (account.value.workspaceId !== workspace.id) {
    return fail(env.requestId, "这个账户不在当前账本。");
  }
  const lines = env.store.listAccountLines(env.actor, accountId);
  if (!lines.ok) {
    return fail(env.requestId, lines.error.message);
  }
  const rules = env.store.listRecurringRules(env.actor, workspace.id);
  if (!rules.ok) {
    return fail(env.requestId, rules.error.message);
  }
  const bound = subscriptionsByAccount(rules.value, accountId, workspace.baseCurrency);
  if (!bound.ok) {
    return fail(env.requestId, bound.error.message);
  }
  const entries = env.store.listEntries(env.actor, workspace.id);
  if (!entries.ok) {
    return fail(env.requestId, entries.error.message);
  }
  const subscriptions = [];
  for (const rule of bound.value.rules) {
    const monthly = monthlyEquivalentMinor(rule, workspace.baseCurrency);
    if (!monthly.ok) {
      return fail(env.requestId, monthly.error.message);
    }
    subscriptions.push({ id: rule.id, name: rule.name, monthlyMinor: monthly.value,
      ...(workspace.type === "personal" && rule.currency !== workspace.baseCurrency
        ? { originalCharge: { amountMinor: rule.amountMinor, currency: rule.currency } } : {}),
    });
  }
  const recent = [];
  for (const entry of [...entries.value].reverse()) {
    if (recent.length >= 8) {
      break;
    }
    const entryLines = env.store.listEntryLines(env.actor, entry.id);
    if (!entryLines.ok) {
      return fail(env.requestId, entryLines.error.message);
    }
    const line = entryLines.value.find((item) => item.accountId === accountId);
    if (line === undefined) {
      continue;
    }
    recent.push({
      entryId: entry.id,
      date: entry.txDate,
      description: entry.description,
      amountMinor: line.amountMinor,
      currency: line.currency,
    });
  }
  const tail = profile.value.cardLast4 === null ? profile.value.currency : `尾号 ${profile.value.cardLast4} · ${profile.value.currency}`;
  return {
    ok: true,
    accountId,
    name: profile.value.name,
    currency: account.value.currency,
    baseCurrency: workspace.baseCurrency,
    balanceMinor: nativeBalance(account.value, lines.value),
    ...(account.value.groupKind === "liability" ? { credit: { limit: profile.value.creditLimitMinor ?? null,
      billing: account.value.billingDay, due: account.value.dueDay } } : {}),
    tail,
    bankPresetCode: profile.value.bankPresetCode,
    includeInNetWorth: account.value.includeInNetWorth,
    groupKind: account.value.groupKind,
    action: actionOf(account.value.groupKind),
    subscriptionMonthlyMinor: bound.value.monthlyTotalMinor,
    ...(subscriptions.some(row => row.originalCharge) ? { subscriptionEstimate: true as const } : {}),
    subscriptions,
    recent,
  };
}

export function toggleNetWorth(env: AccountEnv, accountId: string, includeInNetWorth: boolean): PostOutcome {
  const saved = setIncludeInNetWorth(
    env.store,
    commandOf(env.actor, env.logger, env.requestId, env.nowIso),
    accountId,
    includeInNetWorth,
  );
  if (!saved.ok) {
    return notPosted(env.requestId, saved.error.reasonCode, saved.error.message);
  }
  return postedOutcome(env.requestId, includeInNetWorth ? "已计入净资产" : "已移出净资产");
}

function parsedBalance(env: AccountEnv, accountId: string, amountText: string): Result<number, DomainError> {
  const account = env.store.getAccount(env.actor, accountId);
  if (!account.ok) {
    return account;
  }
  return parseMinor(amountText, minorScale(account.value.currency), true);
}

function rejectCalibrate(env: AccountEnv, currency: string, reasonCode: string, message: string): PostOutcome {
  env.logger.warn("account_calibrate_failed", env.requestId, "mobile.ledger", { reason_code: reasonCode, currency });
  return notPosted(env.requestId, reasonCode, message);
}

export function calibrateAccount(env: AccountEnv, workspace: Workspace, accountId: string, amountText: string): PostOutcome {
  const account = env.store.getAccount(env.actor, accountId);
  if (!account.ok) {
    return rejectCalibrate(env, "UNKNOWN", account.error.reasonCode, account.error.message);
  }
  const currency = account.value.currency;
  const amount = parsedBalance(env, accountId, amountText);
  if (!amount.ok) {
    return rejectCalibrate(env, currency, amount.error.reasonCode, amount.error.message);
  }
  const ctx = commandOf(env.actor, env.logger, env.requestId, env.nowIso);
  if (account.value.groupKind === "valuation") {
    const saved = updateValuationBalance(env.store, ctx, { accountId, balanceMinor: amount.value });
    if (!saved.ok) {
      return rejectCalibrate(env, currency, saved.error.reasonCode, saved.error.message);
    }
    return postedOutcome(env.requestId, "已更新最新估值");
  }
  if (account.value.groupKind !== "liquid") {
    const saved = correctOpeningBalance(env.store, ctx, { accountId, openingBalanceMinor: amount.value });
    if (!saved.ok) {
      return rejectCalibrate(env, currency, saved.error.reasonCode, saved.error.message);
    }
    return postedOutcome(env.requestId, "已修正期初余额");
  }
  const listed = env.store.listAccounts(env.actor, workspace.id);
  if (!listed.ok) {
    return rejectCalibrate(env, currency, listed.error.reasonCode, listed.error.message);
  }
  const existing = listed.value.find(
    (item) => item.archivedAt === null && item.currency === currency && !item.includeInNetWorth && item.name === "校准调整",
  );
  let offsetId = existing?.id;
  if (offsetId === undefined) {
    const created = env.store.createAccount(env.actor, {
      id: env.entryId(),
      workspaceId: workspace.id,
      groupKind: "liquid",
      name: "校准调整",
      currency,
      includeInNetWorth: false,
      openingBalanceMinor: 0,
      openingRateE6: crossRateE6(currency, workspace.baseCurrency),
      billingDay: null,
      dueDay: null,
      archivedAt: null,
      subtype: null,
      bankPresetCode: null,
      cardLast4: null,
      creditLimitMinor: null,
    });
    if (!created.ok) {
      return rejectCalibrate(env, currency, created.error.reasonCode, created.error.message);
    }
    offsetId = created.value.id;
  }
  const txDate = financeDay(env.nowIso, workspace.type);
  const saved = reconcileBalance(env.store, ctx, {
    entryId: env.entryId(),
    workspaceId: workspace.id,
    accountId,
    offsetAccountId: offsetId,
    txDate,
    accrualPeriod: txDate.slice(0, 7),
    description: "余额校准",
    actualBalanceMinor: amount.value,
  });
  if (!saved.ok) {
    return rejectCalibrate(env, currency, saved.error.reasonCode, saved.error.message);
  }
  return postedOutcome(env.requestId, saved.value.changed ? "已按真实余额校准" : "余额已经一致");
}
