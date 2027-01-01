import {
  REASON,
  calculateAssets,
  domainError,
  err,
  inferExchangeRateE6,
  minorScale,
  ok,
  parseIsoDate,
  postLending,
  postStandard,
  postTransfer,
  type ActorContext,
  type Account,
  type AppLogger,
  type CurrencyCode,
  type DomainError,
  type Result,
  type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { commandOf, financeDay } from "./controllerSupport";
import { notPosted, type PostOutcome } from "./invoicePost";
import { rateLabel } from "./ledgerQuery";
import type { EntryFormInput, EntryKindName, RatePreviewInput, RatePreviewModel } from "../ui/model/dailyModels";
import type { ScreenFailure } from "../ui/model/core5Models";

interface FormEnv {
  readonly store: AppLedger;
  readonly actor: ActorContext;
  readonly logger: AppLogger;
  readonly requestId: string;
  readonly nowIso: string;
  readonly entryId: () => string;
  readonly remember: (entryId: string, description: string, categoryId: string | null) => void;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

export function parseMinor(text: string, scale: 0 | 2, allowZero: boolean): Result<number, DomainError> {
  const body = text.trim();
  if (!/^\d+(\.\d+)?$/.test(body)) {
    return err(domainError(REASON.moneyNotInteger, "金额只能是数字，不能用小数浮点解析。"));
  }
  const dot = body.indexOf(".");
  if (scale === 0 && dot !== -1) {
    return err(domainError(REASON.moneyNotInteger, "这个币种没有小数位。"));
  }
  const whole = dot === -1 ? body : body.slice(0, dot);
  const frac = dot === -1 ? "" : body.slice(dot + 1);
  if (frac.length > scale) {
    return err(domainError(REASON.moneyNotInteger, "小数位超过了这个币种的精度。"));
  }
  const digits = `${whole}${frac.padEnd(scale, "0")}`.replace(/^0+(?=\d)/, "");
  let minor = 0;
  for (const char of digits) {
    minor = minor * 10 + (char.charCodeAt(0) - 48);
  }
  if (!Number.isSafeInteger(minor) || minor < 0 || (!allowZero && minor === 0)) {
    return err(domainError(REASON.nonPositiveAmount, "金额必须是大于 0 的整数分。"));
  }
  return ok(minor);
}

function accountsOf(env: FormEnv, workspaceId: string): Result<readonly Account[], DomainError> {
  return env.store.listAccounts(env.actor, workspaceId);
}

function outcome(env: FormEnv, workspaceId: string): PostOutcome {
  const assets = calculateAssets(env.store, env.actor, workspaceId);
  if (!assets.ok) {
    return notPosted(env.requestId, assets.error.reasonCode, assets.error.message);
  }
  return {
    ok: true,
    posted: true,
    requestId: env.requestId,
    reasonCode: null,
    message: "已入账",
    netWorthMinor: assets.value.netWorthMinor,
    liquidMinor: assets.value.liquidMinor,
    valuationMinor: assets.value.valuationMinor,
    receivableMinor: assets.value.receivableMinor,
    liabilityMinor: assets.value.liabilityMinor,
  };
}

function pair(
  listed: readonly Account[],
  paymentId: string,
  otherId: string,
): Result<{ payment: Account; other: Account }, DomainError> {
  const payment = listed.find((account) => account.id === paymentId);
  const other = listed.find((account) => account.id === otherId);
  if (payment === undefined || other === undefined || payment.archivedAt !== null || other.archivedAt !== null) {
    return err(domainError(REASON.notFound, "选中的账户不在当前账本。"));
  }
  return ok({ payment, other });
}

function amounts(
  input: { readonly amountText: string; readonly settledText?: string },
  payment: Account,
  other: Account,
  pricedIsOther: boolean,
): Result<{ priced: number; settled: number | undefined; cross: boolean }, DomainError> {
  const cross = payment.currency !== other.currency;
  const pricedCurrency = pricedIsOther ? other.currency : payment.currency;
  const priced = parseMinor(input.amountText, minorScale(pricedCurrency), false);
  if (!priced.ok) {
    return priced;
  }
  if (!cross) {
    return ok({ priced: priced.value, settled: undefined, cross });
  }
  const settled = parseMinor(input.settledText ?? "", minorScale(payment.currency), false);
  if (!settled.ok) {
    return settled;
  }
  return ok({ priced: priced.value, settled: settled.value, cross });
}

export function previewRate(
  env: FormEnv,
  workspace: Workspace,
  input: RatePreviewInput,
): RatePreviewModel | ScreenFailure {
  const listed = accountsOf(env, workspace.id);
  if (!listed.ok) {
    return fail(env.requestId, listed.error.message);
  }
  const found = pair(listed.value, input.paymentAccountId, input.otherAccountId);
  if (!found.ok) {
    return fail(env.requestId, found.error.message);
  }
  const pricedIsOther = input.kind === "expense" || input.kind === "income" || input.kind === "transfer";
  const parsed = amounts(input, found.value.payment, found.value.other, pricedIsOther);
  if (!parsed.ok) {
    return fail(env.requestId, parsed.error.message);
  }
  if (!parsed.value.cross || parsed.value.settled === undefined) {
    return { ok: true, crossCurrency: false, rateE6: null, rateLabel: null };
  }
  const pricedCurrency: CurrencyCode = pricedIsOther ? found.value.other.currency : found.value.payment.currency;
  const rate = inferExchangeRateE6(parsed.value.priced, pricedCurrency, parsed.value.settled, found.value.payment.currency);
  if (!rate.ok) {
    return fail(env.requestId, rate.error.message);
  }
  return { ok: true, crossCurrency: true, rateE6: rate.value, rateLabel: rateLabel(rate.value) };
}

function postKind(env: FormEnv, workspace: Workspace, input: EntryFormInput, payment: Account, other: Account, priced: number, settled: number | undefined): PostOutcome {
  const ctx = commandOf(env.actor, env.logger, env.requestId, env.nowIso);
  const period = input.txDate.slice(0, 7);
  const entryId = env.entryId();
  if (input.kind === "transfer") {
    const posted = postTransfer(env.store, ctx, {
      entryId,
      workspaceId: workspace.id,
      txDate: input.txDate,
      accrualPeriod: period,
      description: input.description.trim(),
      fromAccountId: payment.id,
      toAccountId: other.id,
      fromAmountMinor: settled ?? priced,
      toAmountMinor: priced,
    });
    if (!posted.ok) {
      return notPosted(env.requestId, posted.error.reasonCode, posted.error.message);
    }
    return outcome(env, workspace.id);
  }
  if (input.kind === "lending" || input.kind === "borrowing") {
    if (payment.currency !== other.currency) {
      return notPosted(env.requestId, "currency_mismatch", "借贷两边必须是同一币种。");
    }
    const posted = postLending(env.store, ctx, {
      entryId,
      workspaceId: workspace.id,
      txDate: input.txDate,
      accrualPeriod: period,
      description: input.description.trim(),
      cashAccountId: payment.id,
      principalAccountId: other.id,
      amountMinor: priced,
      kind: input.kind,
    });
    if (!posted.ok) {
      return notPosted(env.requestId, posted.error.reasonCode, posted.error.message);
    }
    return outcome(env, workspace.id);
  }
  const kind: EntryKindName = input.kind;
  const posted = postStandard(env.store, ctx, {
    entryId,
    workspaceId: workspace.id,
    txDate: input.txDate,
    accrualPeriod: period,
    description: input.description.trim(),
    categoryKind: kind === "income" ? "income" : "expense",
    categoryId: null,
    paymentAccountId: payment.id,
    categoryAccountId: other.id,
    amountMinor: priced,
    settledAmountMinor: settled,
  });
  if (!posted.ok) {
    return notPosted(env.requestId, posted.error.reasonCode, posted.error.message);
  }
  env.remember(entryId, input.description.trim(), null);
  return outcome(env, workspace.id);
}

export function postEntryForm(env: FormEnv, workspace: Workspace, input: EntryFormInput): PostOutcome {
  const dated = parseIsoDate(input.txDate);
  if (!dated.ok) {
    return notPosted(env.requestId, dated.error.reasonCode, dated.error.message);
  }
  if (input.txDate > financeDay(env.nowIso, workspace.type)) {
    return notPosted(env.requestId,"rejected","不能提前记入未来流水，请检查日期或设置提醒。");
  }
  if (input.description.trim().length === 0) {
    return notPosted(env.requestId, "rejected", "描述不能是空白。");
  }
  const listed = accountsOf(env, workspace.id);
  if (!listed.ok) {
    return notPosted(env.requestId, listed.error.reasonCode, listed.error.message);
  }
  const found = pair(listed.value, input.paymentAccountId, input.otherAccountId);
  if (!found.ok) {
    return notPosted(env.requestId, found.error.reasonCode, found.error.message);
  }
  const pricedIsOther = input.kind === "expense" || input.kind === "income" || input.kind === "transfer";
  const parsed = amounts(input, found.value.payment, found.value.other, pricedIsOther);
  if (!parsed.ok) {
    return notPosted(env.requestId, parsed.error.reasonCode, parsed.error.message);
  }
  return postKind(env, workspace, input, found.value.payment, found.value.other, parsed.value.priced, parsed.value.settled);
}
