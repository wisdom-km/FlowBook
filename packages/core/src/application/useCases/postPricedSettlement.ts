import { inferExchangeRateE6 } from "../../domain/currency";
import { draftLine } from "../../domain/draftLine";
import type { CurrencyCode } from "../../domain/money";
import { REASON, domainError, err } from "../../domain/result";
import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import type { LedgerStore } from "../ports/ledgerStore";
import { postJournalEntry } from "../postJournalEntry";
import { runCommand } from "../runCommand";

export interface PricedSettlementInput {
  readonly entryId: string;
  readonly workspaceId: string;
  readonly txDate: string;
  readonly description: string;
  readonly originalCurrency: CurrencyCode;
  readonly originalMinor: number;
  readonly settledCurrency: CurrencyCode;
  readonly settledMinor: number;
  readonly bookMinor: number;
  readonly paymentAccountId: string;
  readonly categoryAccountId: string;
  readonly settlementKind: "estimated" | "actual";
  readonly bookKind: "reference" | "manual";
  readonly referenceSource?: string;
}

export function postPricedSettlement(store: LedgerStore, ctx: CommandContext, input: PricedSettlementInput) {
  return runCommand(store, ctx, "standard", tx => {
    const book = tx.getWorkspace(ctx.actor, input.workspaceId);
    if (!book.ok) return book;
    const payment = tx.getAccount(ctx.actor, input.paymentAccountId);
    if (!payment.ok) return payment;
    const expense = tx.getAccount(ctx.actor, input.categoryAccountId);
    if (!expense.ok) return expense;
    const base = book.value.baseCurrency;
    if (!payment.value.includeInNetWorth || payment.value.groupKind !== "liquid" ||
        payment.value.currency !== input.settledCurrency || expense.value.includeInNetWorth ||
        expense.value.name !== "日常支出" || expense.value.currency !== base) {
      return err(domainError(REASON.currencyMismatch, "请核对支付账户和本位币支出科目。"));
    }
    if (![input.originalMinor, input.settledMinor, input.bookMinor].every(value => Number.isSafeInteger(value) && value > 0) ||
        (base === input.settledCurrency && input.settledMinor !== input.bookMinor)) {
      return err(domainError(REASON.nonPositiveAmount, "请核对原价、结算与本位币金额。"));
    }
    const rate = inferExchangeRateE6(input.settledMinor, input.settledCurrency, input.bookMinor, base);
    if (!rate.ok) return rate;
    const source = JSON.stringify({
      kind: "priced_settlement", originalCurrency: input.originalCurrency, originalMinor: input.originalMinor,
      settledCurrency: input.settledCurrency, settlementKind: input.settlementKind, bookKind: input.bookKind,
      rateDate: input.bookKind === "reference" ? input.txDate : null, referenceSource: input.referenceSource ?? null,
    });
    return postJournalEntry(tx, ctx, {
      id: input.entryId, workspaceId: input.workspaceId, txDate: input.txDate, accrualPeriod: input.txDate.slice(0, 7),
      description: input.description, categoryId: null, categoryKind: "expense", entryKind: "standard",
      source, linkedEntryId: null, parentEntryId: null,
      lines: [
        draftLine(`${input.entryId}:pay`, payment.value.id, "credit", {
          amountMinor: input.settledMinor, currency: input.settledCurrency, exchangeRateE6: rate.value, baseAmountMinor: input.bookMinor,
        }),
        draftLine(`${input.entryId}:cat`, expense.value.id, "debit", {
          amountMinor: input.bookMinor, currency: base, exchangeRateE6: 1_000_000, baseAmountMinor: input.bookMinor,
        }),
      ],
    });
  }, () => ctx.logger.info("entry_saved", ctx.requestId, LEDGER_MODULE, { entry_kind: "standard" }));
}
