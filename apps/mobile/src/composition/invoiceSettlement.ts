import {
  convertMinor, crossRateE6, FALLBACK_CNY_PER_UNIT_E6, postPricedSettlement,
  type FxRateQuote, type Workspace,
} from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import { validDraftDate } from "./assistantDraftAccounts";
import { commandOf } from "./controllerSupport";
import { notPosted, postedOutcome, type InvoiceConfirmInput } from "./invoicePost";

export interface SettlementQuote {
  readonly settledMinor: number;
  readonly bookMinor: number;
  readonly date: string;
  readonly source: string;
}

function key(workspace: Workspace, input: InvoiceConfirmInput) {
  return JSON.stringify([workspace.id, input.cardId, input.txDate, input.amountMinor, input.paymentAccountId]);
}

export function bindInvoiceSettlement(
  deps: AppControllerDeps, current: () => Workspace | null, suggestions: ReadonlyMap<string, InvoiceConfirmInput>,
) {
  // Only attested quotes held by this controller can authorize an estimated settlement.
  const references = new Map<string, { readonly key: string; readonly quote: SettlementQuote; readonly paymentToBook: number }>();
  const requests = new Map<string, object>();
  function release(cardId: string) {
    requests.delete(cardId);
    references.delete(cardId);
  }

  function paymentOf(workspace: Workspace, source: InvoiceConfirmInput, input: InvoiceConfirmInput) {
    const account = deps.store.readAccountProfile(deps.actor, input.paymentAccountId);
    const listed = deps.store.listAccounts(deps.actor, workspace.id);
    if (!account.ok || !listed.ok || !listed.value.some(item => item.id === account.value.id) ||
        account.value.archivedAt !== null || !account.value.includeInNetWorth || account.value.groupKind !== "liquid" ||
        account.value.currency !== source.paymentCurrency) return null;
    return account.value;
  }

  async function quote(workspace: Workspace, source: InvoiceConfirmInput, input: InvoiceConfirmInput): Promise<SettlementQuote | null> {
    const account = paymentOf(workspace, source, input);
    const original = source.currency;
    if (!deps.fx || !original || !account || !validDraftDate(input.txDate) || !Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) return null;
    const cardId = input.cardId ?? "";
    const ticket = {};
    release(cardId);
    requests.set(cardId, ticket);
    const fx = deps.fx;
    const requestId = deps.requestId();
    const currencies = [...new Set([original, account.currency, workspace.baseCurrency])].filter(currency => currency !== "CNY");
    try {
      const table = { ...FALLBACK_CNY_PER_UNIT_E6 };
      const accepted = await Promise.all(currencies.map(async (currency): Promise<FxRateQuote | null> => {
        const result = await fx.getRate({ requestId, workspaceId: workspace.id, baseCurrency: currency, quoteCurrency: "CNY",
          rateDate: input.txDate, requireDateEvidence: true });
        if (!result.ok || result.value.isFallback || result.value.baseCurrency !== currency || result.value.quoteCurrency !== "CNY" ||
            result.value.rateDate !== input.txDate || !Number.isSafeInteger(result.value.rateE6) || result.value.rateE6 <= 0) return null;
        return result.value;
      }));
      if (accepted.some(item => item === null)) return null;
      for (const result of accepted) if (result) table[result.baseCurrency] = result.rateE6;
      const paymentToBook = crossRateE6(account.currency, workspace.baseCurrency, table);
      const settledMinor = convertMinor(input.amountMinor, crossRateE6(original, account.currency, table), original, account.currency);
      const bookMinor = convertMinor(settledMinor, paymentToBook, account.currency, workspace.baseCurrency);
      if (settledMinor <= 0 || bookMinor <= 0) return null;
      const sourceNames = [...new Set(accepted.flatMap(item => item ? [item.source === "public_dated" ? "公开汇率（ER API）" : item.source] : []))].join(" / ");
      const value = { settledMinor, bookMinor, date: input.txDate, source: sourceNames };
      if (requests.get(cardId) !== ticket) return null;
      references.set(cardId, { key: key(workspace, input), quote: value, paymentToBook });
      return value;
    } catch {
      deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "fx_quote_unavailable" });
      return null;
    } finally {
      if (requests.get(cardId) === ticket) requests.delete(cardId);
    }
  }

  function post(workspace: Workspace, source: InvoiceConfirmInput, input: InvoiceConfirmInput, requestId: string, entryId: string) {
    function reject(code: string, message: string) {
      deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: code });
      return notPosted(requestId, code, message);
    }
    const account = paymentOf(workspace, source, input);
    if (!account || !source.currency || input.linkPersonalAdvance || source.direction !== "expense") {
      return reject("settlement_account", "请选择草稿所示扣款币种的支付账户。");
    }
    if (!validDraftDate(input.txDate)) return reject("invalid_date", "请核对交易日期。");
    const savedQuote = references.get(input.cardId ?? "");
    const reference = savedQuote?.key === key(workspace, input) ? savedQuote : undefined;
    if (input.useFxEstimate && (!reference || input.settledAmountMinor !== undefined || input.bookAmountMinor !== undefined)) {
      return reject("settlement_quote_required", "请刷新交易日估算，或手填实际扣款。");
    }
    const estimated = input.useFxEstimate === true;
    const settledMinor = estimated ? reference?.quote.settledMinor ?? 0 : input.settledAmountMinor ?? 0;
    if (!Number.isSafeInteger(settledMinor) || settledMinor <= 0) return reject("settlement_amount_required", "请填写实际扣款，或主动采用参考估算。");
    let bookMinor = input.bookAmountMinor ?? settledMinor;
    const needsBook = account.currency !== workspace.baseCurrency;
    const usesReference = estimated || (needsBook && input.bookAmountMinor === undefined);
    if (usesReference) {
      if (!reference) return reject("settlement_book_amount_required", "缺少可核实的交易日汇率，请补填本位币金额。");
      try {
        bookMinor = estimated ? reference.quote.bookMinor : convertMinor(settledMinor, reference.paymentToBook, account.currency, workspace.baseCurrency);
      } catch {
        return reject("settlement_book_amount_required", "本位币换算超出范围，请核对金额。");
      }
    }
    const posted = postPricedSettlement(deps.store, commandOf(deps.actor, deps.logger, requestId, deps.now()), {
      entryId, workspaceId: workspace.id, txDate: input.txDate, description: input.description,
      originalCurrency: source.currency, originalMinor: input.amountMinor, settledCurrency: account.currency,
      settledMinor, bookMinor, paymentAccountId: account.id, categoryAccountId: source.categoryAccountId,
      settlementKind: estimated ? "estimated" : "actual", bookKind: usesReference ? "reference" : "manual",
      referenceSource: usesReference ? reference?.quote.source : undefined,
    });
    return posted.ok ? postedOutcome(requestId, "已入账") : notPosted(requestId, posted.error.reasonCode, posted.error.message);
  }
  function quoteInvoiceSettlement(input: InvoiceConfirmInput) {
    const workspace = current();
    const source = input.cardId ? suggestions.get(input.cardId) : undefined;
    return workspace && source?.paymentCurrency && source.workspaceId === workspace.id
      ? quote(workspace, source, input) : Promise.resolve(null);
  }
  return { release, post, quoteInvoiceSettlement };
}
