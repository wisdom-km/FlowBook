import {
  correctOpeningBalance,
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
import { commandOf } from "./controllerSupport";
import { notPosted, type PostOutcome } from "./invoicePost";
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

function done(requestId: string, message: string): PostOutcome {
  return {
    ok: true,
    posted: true,
    requestId,
    reasonCode: null,
    message,
    netWorthMinor: null,
    liquidMinor: null,
    valuationMinor: null,
    receivableMinor: null,
    liabilityMinor: null,
  };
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
    subscriptions.push({ id: rule.id, name: rule.name, monthlyMinor: monthly.value });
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
    balanceMinor: nativeBalance(account.value, lines.value),
    tail,
    bankPresetCode: profile.value.bankPresetCode,
    includeInNetWorth: account.value.includeInNetWorth,
    groupKind: account.value.groupKind,
    action: actionOf(account.value.groupKind),
    subscriptionMonthlyMinor: bound.value.monthlyTotalMinor,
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
  return {
    ok: true,
    posted: true,
    requestId: env.requestId,
    reasonCode: null,
    message: includeInNetWorth ? "已计入净资产" : "已移出净资产",
    netWorthMinor: null,
    liquidMinor: null,
    valuationMinor: null,
    receivableMinor: null,
    liabilityMinor: null,
  };
}

function parsedBalance(env: AccountEnv, accountId: string, amountText: string): Result<number, DomainError> {
  const account = env.store.getAccount(env.actor, accountId);
  if (!account.ok) {
    return account;
  }
  return parseMinor(amountText, minorScale(account.value.currency), true);
}

export function calibrateAccount(env: AccountEnv, workspace: Workspace, accountId: string, amountText: string): PostOutcome {
  const account = env.store.getAccount(env.actor, accountId);
  if (!account.ok) {
    return notPosted(env.requestId, account.error.reasonCode, account.error.message);
  }
  const amount = parsedBalance(env, accountId, amountText);
  if (!amount.ok) {
    return notPosted(env.requestId, amount.error.reasonCode, amount.error.message);
  }
  const ctx = commandOf(env.actor, env.logger, env.requestId, env.nowIso);
  if (account.value.groupKind === "valuation") {
    const saved = updateValuationBalance(env.store, ctx, { accountId, balanceMinor: amount.value });
    if (!saved.ok) {
      return notPosted(env.requestId, saved.error.reasonCode, saved.error.message);
    }
    return done(env.requestId, "已更新最新估值");
  }
  if (account.value.groupKind !== "liquid") {
    const saved = correctOpeningBalance(env.store, ctx, { accountId, openingBalanceMinor: amount.value });
    if (!saved.ok) {
      return notPosted(env.requestId, saved.error.reasonCode, saved.error.message);
    }
    return done(env.requestId, "已修正期初余额");
  }
  const listed = env.store.listAccounts(env.actor, workspace.id);
  if (!listed.ok) {
    return notPosted(env.requestId, listed.error.reasonCode, listed.error.message);
  }
  const offset = listed.value.find((item) => item.id !== accountId && item.archivedAt === null && item.currency === account.value.currency);
  if (offset === undefined) {
    return notPosted(env.requestId, "not_found", "校准需要同一个币种的另一个账户。");
  }
  const saved = reconcileBalance(env.store, ctx, {
    entryId: env.entryId(),
    workspaceId: workspace.id,
    accountId,
    offsetAccountId: offset.id,
    txDate: env.nowIso.slice(0, 10),
    accrualPeriod: env.nowIso.slice(0, 7),
    description: "余额校准",
    actualBalanceMinor: amount.value,
  });
  if (!saved.ok) {
    return notPosted(env.requestId, saved.error.reasonCode, saved.error.message);
  }
  return done(env.requestId, saved.value.changed ? "已按真实余额校准" : "余额已经一致");
}
