import type { CommandContext } from "./commandContext";
import type { LedgerTx } from "./ports/ledgerStore";
import type { PostStandardInput } from "./useCases/postEntry";
import { draftLine } from "../domain/draftLine";
import { assertSplitSum } from "../domain/doubleEntry";
import { allocateBase, lockActualSettlement, lockToBase, type LockedAmount } from "../domain/fxLock";
import type { Account, Direction, DraftEntry } from "../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../domain/result";
import { verifyInvoiceTotals } from "../domain/tax";

function taxOf(input: PostStandardInput): Result<{ taxRateBps: number | null; taxAmountMinor: number | null } | null, DomainError> {
  const present =
    input.netMinor !== undefined ||
    input.taxMinor !== undefined ||
    input.grossMinor !== undefined ||
    input.taxRateBps !== undefined;
  if (!present) {
    return ok(null);
  }
  if (input.netMinor === undefined || input.taxMinor === undefined || input.grossMinor === undefined) {
    return err(domainError(REASON.invoiceTotalsMismatch, "税额三项必须同时给出，不能静默通过。见 PRD.md AC-05。"));
  }
  const verified = verifyInvoiceTotals(input.netMinor, input.taxMinor, input.grossMinor);
  if (!verified.ok) {
    return verified;
  }
  if (input.grossMinor !== input.amountMinor) {
    return err(domainError(REASON.invoiceTotalsMismatch, "价税合计必须等于入账金额。见 PRD.md AC-05。"));
  }
  return ok({ taxRateBps: input.taxRateBps ?? null, taxAmountMinor: input.taxMinor });
}

function legs(
  input: PostStandardInput,
  payment: Account,
  category: Account,
  base: Account["currency"],
): Result<{ payment: LockedAmount; priced: LockedAmount }, DomainError> {
  if (payment.currency === category.currency) {
    if (input.settledAmountMinor !== undefined && input.settledAmountMinor !== input.amountMinor) {
      return err(domainError(REASON.unbalancedEntry, "同币种实扣金额必须等于计价金额。见 PRD.md AC-01。"));
    }
    const locked = lockToBase(input.amountMinor, payment.currency, base, input.exchangeRateE6 ?? null);
    if (!locked.ok) {
      return locked;
    }
    return ok({ payment: locked.value, priced: locked.value });
  }
  if (input.settledAmountMinor === undefined) {
    return err(domainError(REASON.rateNotPositive, "跨币种必须给出实际扣款或实到金额。见 PRD.md AC-04。"));
  }
  const locked = lockActualSettlement(
    input.amountMinor,
    category.currency,
    input.settledAmountMinor,
    payment.currency,
    base,
  );
  if (!locked.ok) {
    return locked;
  }
  return ok({ payment: locked.value.settled, priced: locked.value.priced });
}

function toDraft(input: PostStandardInput, lines: DraftEntry["lines"]): DraftEntry {
  return {
    id: input.entryId,
    workspaceId: input.workspaceId,
    entryKind: "standard",
    txDate: input.txDate,
    accrualPeriod: input.accrualPeriod,
    description: input.description,
    categoryId: input.categoryId,
    categoryKind: input.categoryKind,
    source: null,
    linkedEntryId: null,
    parentEntryId: null,
    lines,
  };
}

export function buildStandardDraft(
  tx: LedgerTx,
  ctx: CommandContext,
  input: PostStandardInput,
): Result<DraftEntry, DomainError> {
  const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
  if (!workspace.ok) {
    return workspace;
  }
  const payment = tx.getAccount(ctx.actor, input.paymentAccountId);
  const category = tx.getAccount(ctx.actor, input.categoryAccountId);
  if (!payment.ok) {
    return payment;
  }
  if (!category.ok) {
    return category;
  }
  const tax = taxOf(input);
  if (!tax.ok) {
    return tax;
  }
  const locked = legs(input, payment.value, category.value, workspace.value.baseCurrency);
  if (!locked.ok) {
    return locked;
  }
  const paymentDirection: Direction = input.categoryKind === "expense" ? "credit" : "debit";
  const categoryDirection: Direction = input.categoryKind === "expense" ? "debit" : "credit";
  const splits = input.splits ?? [];
  if (splits.length === 0) {
    return ok(
      toDraft(input, [
        draftLine(`${input.entryId}:pay`, payment.value.id, paymentDirection, locked.value.payment),
        draftLine(
          `${input.entryId}:cat`,
          category.value.id,
          categoryDirection,
          locked.value.priced,
          tax.value?.taxRateBps ?? null,
          tax.value?.taxAmountMinor ?? null,
        ),
      ]),
    );
  }
  const summed = assertSplitSum(input.amountMinor, splits.map((part) => part.amountMinor));
  if (!summed.ok) {
    return summed;
  }
  const bases = allocateBase(locked.value.priced.baseAmountMinor, splits.map((part) => part.amountMinor));
  if (!bases.ok) {
    return bases;
  }
  const lines = [draftLine(`${input.entryId}:pay`, payment.value.id, paymentDirection, locked.value.payment)];
  for (let index = 0; index < splits.length; index += 1) {
    const part = splits[index];
    const share = bases.value[index];
    if (!part || share === undefined) {
      return err(domainError(REASON.splitMismatch, "拆单子行缺失。见 PRD.md 第 7 节。"));
    }
    const account = tx.getAccount(ctx.actor, part.accountId);
    if (!account.ok) {
      return account;
    }
    if (account.value.currency !== category.value.currency) {
      return err(domainError(REASON.currencyMismatch, "拆单子行币种必须与主单一致。见 ARCHITECTURE.md 第 9.1 节。"));
    }
    lines.push(
      draftLine(
        part.lineId,
        part.accountId,
        categoryDirection,
        {
          amountMinor: part.amountMinor,
          currency: category.value.currency,
          exchangeRateE6: locked.value.priced.exchangeRateE6,
          baseAmountMinor: share,
        },
        index === 0 ? (tax.value?.taxRateBps ?? null) : null,
        index === 0 ? (tax.value?.taxAmountMinor ?? null) : null,
      ),
    );
  }
  return ok(toDraft(input, lines));
}
