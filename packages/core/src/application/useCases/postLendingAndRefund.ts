import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import { openPrincipal, postBalancedPair, requireOpenOriginal } from "../postJournalEntry";
import type { LedgerStore, LedgerTx } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { lockToBase, type LockedAmount } from "../../domain/fxLock";
import type { EntryKind, JournalEntry, JournalLine } from "../../domain/ledgerTypes";
import { bigintToSafeNumber, roundDivHalfAway } from "../../domain/fixedPoint";
import { addMinor } from "../../domain/money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";

interface CashPrincipalInput {
  readonly entryId: string;
  readonly workspaceId: string;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly cashAccountId: string;
  readonly principalAccountId: string;
  readonly amountMinor: number;
}

export interface PostLendingInput extends CashPrincipalInput {
  readonly kind: "lending" | "borrowing";
}

export interface PostRepaymentInput extends CashPrincipalInput {
  readonly originalEntryId: string;
  readonly linkId: string;
}

export interface PostBadDebtInput {
  readonly entryId: string;
  readonly workspaceId: string;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly receivableAccountId: string;
  readonly sinkAccountId: string;
  readonly originalEntryId: string;
  readonly linkId: string;
  readonly amountMinor: number;
}

export interface PostRefundInput extends CashPrincipalInput {
  readonly originalEntryId: string;
}

function saved(ctx: CommandContext, entry: JournalEntry): void {
  ctx.logger.info("entry_saved", ctx.requestId, LEDGER_MODULE, { entry_kind: entry.entryKind });
}

function debitBaseTotal(lines: readonly JournalLine[]): number {
  let total = 0;
  for (const line of lines) {
    if (line.direction === "debit") {
      total = addMinor(total, line.baseAmountMinor);
    }
  }
  return total;
}

function refundedAmounts(
  tx: LedgerTx,
  ctx: CommandContext,
  workspaceId: string,
  originalEntryId: string,
): Result<{base:number; cash:number; priced:number}, DomainError> {
  const entries = tx.listEntries(ctx.actor, workspaceId);
  if (!entries.ok) {
    return entries;
  }
  let base = 0, cash = 0, priced = 0;
  for (const entry of entries.value) {
    if (entry.entryKind !== "refund" || entry.parentEntryId !== originalEntryId || entry.approvalStatus === "voided") {
      continue;
    }
    const lines = tx.listEntryLines(ctx.actor, entry.id);
    if (!lines.ok) {
      return lines;
    }
    base = addMinor(base, debitBaseTotal(lines.value));
    for (const line of lines.value) {
      if (line.direction === "debit") cash = addMinor(cash,line.amountMinor);
      else priced = addMinor(priced,line.amountMinor);
    }
  }
  return ok({base,cash,priced});
}

function lockedBase(
  tx: LedgerTx,
  ctx: CommandContext,
  input: CashPrincipalInput,
): Result<LockedAmount, DomainError> {
  const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
  const cash = tx.getAccount(ctx.actor, input.cashAccountId);
  if (!workspace.ok) {
    return workspace;
  }
  if (!cash.ok) {
    return cash;
  }
  return lockToBase(input.amountMinor, cash.value.currency, workspace.value.baseCurrency, null);
}

export function postLending(
  store: LedgerStore,
  ctx: CommandContext,
  input: PostLendingInput,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, input.kind, (tx) => {
    const principal = tx.getAccount(ctx.actor, input.principalAccountId);
    if (!principal.ok) {
      return principal;
    }
    const expect = input.kind === "lending" ? "receivable" : "liability";
    if (principal.value.groupKind !== expect) {
      return err(domainError(REASON.groupKindRejected, "借出必须记入应收，借入必须记入负债。见 PRD.md AC-07。"));
    }
    const locked = lockedBase(tx, ctx, input);
    if (!locked.ok) {
      return locked;
    }
    const debitAccountId = input.kind === "lending" ? input.principalAccountId : input.cashAccountId;
    const creditAccountId = input.kind === "lending" ? input.cashAccountId : input.principalAccountId;
    return postBalancedPair(tx, ctx, {
      entryId: input.entryId,
      workspaceId: input.workspaceId,
      entryKind: input.kind,
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      categoryId: null,
      categoryKind: null,
      source: null,
      linkedEntryId: null,
      parentEntryId: null,
      debit: { lineId: `${input.entryId}:dr`, accountId: debitAccountId, locked: locked.value },
      credit: { lineId: `${input.entryId}:cr`, accountId: creditAccountId, locked: locked.value },
    });
  }, (entry) => saved(ctx, entry));
}

export function postRepayment(
  store: LedgerStore,
  ctx: CommandContext,
  input: PostRepaymentInput,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, "lending", (tx) => {
    const original = requireOpenOriginal(tx, ctx, input.workspaceId, input.originalEntryId);
    if (!original.ok) {
      return original;
    }
    if (original.value.entryKind !== "lending" && original.value.entryKind !== "borrowing") {
      return err(domainError(REASON.groupKindRejected, "还款只能核销借出或借入。见 PRD.md AC-07。"));
    }
    const open = openPrincipal(tx, ctx, input.workspaceId, input.originalEntryId, input.principalAccountId);
    if (!open.ok) {
      return open;
    }
    if (input.amountMinor > open.value) {
      return err(domainError(REASON.openAmountExceeded, "还款金额超过未结余额。见 PRD.md AC-07。"));
    }
    const locked = lockedBase(tx, ctx, input);
    if (!locked.ok) {
      return locked;
    }
    const kind: EntryKind = original.value.entryKind;
    const debitAccountId = kind === "lending" ? input.cashAccountId : input.principalAccountId;
    const creditAccountId = kind === "lending" ? input.principalAccountId : input.cashAccountId;
    const posted = postBalancedPair(tx, ctx, {
      entryId: input.entryId,
      workspaceId: input.workspaceId,
      entryKind: kind,
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      categoryId: null,
      categoryKind: null,
      source: null,
      linkedEntryId: null,
      parentEntryId: input.originalEntryId,
      debit: { lineId: `${input.entryId}:dr`, accountId: debitAccountId, locked: locked.value },
      credit: { lineId: `${input.entryId}:cr`, accountId: creditAccountId, locked: locked.value },
    });
    if (!posted.ok) {
      return posted;
    }
    tx.insertSettlement({
      id: input.linkId,
      workspaceId: input.workspaceId,
      fromEntryId: input.entryId,
      toEntryId: input.originalEntryId,
      amountMinor: input.amountMinor,
    });
    return posted;
  }, (entry) => saved(ctx, entry));
}

export function postBadDebt(
  store: LedgerStore,
  ctx: CommandContext,
  input: PostBadDebtInput,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, "lending", (tx) => {
    const receivable = tx.getAccount(ctx.actor, input.receivableAccountId);
    const sink = tx.getAccount(ctx.actor, input.sinkAccountId);
    if (!receivable.ok) {
      return receivable;
    }
    if (!sink.ok) {
      return sink;
    }
    if (receivable.value.groupKind !== "receivable" || sink.value.includeInNetWorth) {
      return err(domainError(REASON.groupKindRejected, "坏账只能从应收转到不计入净资产的账户。见 PRD.md AC-07。"));
    }
    const original = requireOpenOriginal(tx, ctx, input.workspaceId, input.originalEntryId);
    if (!original.ok) {
      return original;
    }
    const open = openPrincipal(tx, ctx, input.workspaceId, input.originalEntryId, input.receivableAccountId);
    if (!open.ok) {
      return open;
    }
    if (input.amountMinor > open.value) {
      return err(domainError(REASON.openAmountExceeded, "坏账金额超过未结应收。见 PRD.md AC-07。"));
    }
    const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
    if (!workspace.ok) {
      return workspace;
    }
    const locked = lockToBase(input.amountMinor, receivable.value.currency, workspace.value.baseCurrency, null);
    if (!locked.ok) {
      return locked;
    }
    const posted = postBalancedPair(tx, ctx, {
      entryId: input.entryId,
      workspaceId: input.workspaceId,
      entryKind: "lending",
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      categoryId: null,
      categoryKind: null,
      source: "bad_debt",
      linkedEntryId: null,
      parentEntryId: input.originalEntryId,
      debit: { lineId: `${input.entryId}:dr`, accountId: input.sinkAccountId, locked: locked.value },
      credit: { lineId: `${input.entryId}:cr`, accountId: input.receivableAccountId, locked: locked.value },
    });
    if (!posted.ok) {
      return posted;
    }
    tx.insertSettlement({
      id: input.linkId,
      workspaceId: input.workspaceId,
      fromEntryId: input.entryId,
      toEntryId: input.originalEntryId,
      amountMinor: input.amountMinor,
    });
    return posted;
  }, (entry) => saved(ctx, entry));
}

export function postRefund(
  store: LedgerStore,
  ctx: CommandContext,
  input: PostRefundInput,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, "refund", (tx) => {
    const original = requireOpenOriginal(tx, ctx, input.workspaceId, input.originalEntryId);
    if (!original.ok) {
      return original;
    }
    if (original.value.categoryKind !== "expense") {
      return err(domainError(REASON.groupKindRejected, "退款必须挂接原支出。见 PRD.md AC-09。"));
    }
    const originalLines = tx.listEntryLines(ctx.actor, original.value.id);
    if (!originalLines.ok) {
      return originalLines;
    }
    const originalBase = debitBaseTotal(originalLines.value);
    if (originalBase <= 0) {
      return err(domainError(REASON.notFound, "原支出没有借方本位币金额。"));
    }
    const already = refundedAmounts(tx, ctx, input.workspaceId, input.originalEntryId);
    if (!already.ok) {
      return already;
    }
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      return err(domainError(REASON.nonPositiveAmount,"退款金额须为正整数最小单位。"));
    }
    let refundCash: LockedAmount, refundCategory: LockedAmount;
    const cash = originalLines.value.find(l=>l.direction==="credit" && l.accountId===input.cashAccountId);
    const priced = originalLines.value.find(l=>l.direction==="debit" && l.accountId===input.principalAccountId);
    if (cash && input.amountMinor > cash.amountMinor - already.value.cash) {
      return err(domainError(REASON.openAmountExceeded,"退款超过原实付金额。"));
    }
    if (cash && priced && originalLines.value.length===2) {
      const totalCash = addMinor(already.value.cash,input.amountMinor);
      // Allocate by cumulative refunded cash to reconcile the final cent to the original invoice.
      // A partial refund must leave a representable residual on both sides.
      const share = (total:number) => totalCash === cash.amountMinor ? total :
        Math.min(total-1,bigintToSafeNumber(roundDivHalfAway(
          BigInt(total)*BigInt(totalCash), BigInt(cash.amountMinor)), "refund"));
      const baseAmountMinor = share(originalBase) - already.value.base;
      const amountMinor = share(priced.amountMinor) - already.value.priced;
      if (baseAmountMinor <= 0 || amountMinor <= 0) return err(domainError(REASON.nonPositiveAmount,"退款小于可分摊的最小货币单位。"));
      refundCash = {currency:cash.currency,amountMinor:input.amountMinor,baseAmountMinor,exchangeRateE6:cash.exchangeRateE6};
      refundCategory = {currency:priced.currency,amountMinor,baseAmountMinor,exchangeRateE6:priced.exchangeRateE6};
    } else {
      const locked = lockedBase(tx, ctx, input);
      if (!locked.ok) return locked;
      refundCash = refundCategory = locked.value;
    }
    if (addMinor(already.value.base, refundCash.baseAmountMinor) > originalBase) {
      return err(domainError(REASON.openAmountExceeded, "退款合计不能超过原支出。见 PRD.md AC-09。"));
    }
    return postBalancedPair(tx, ctx, {
      entryId: input.entryId,
      workspaceId: input.workspaceId,
      entryKind: "refund",
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      categoryId: original.value.categoryId,
      categoryKind: null,
      source: null,
      linkedEntryId: null,
      parentEntryId: input.originalEntryId,
      debit: { lineId: `${input.entryId}:dr`, accountId: input.cashAccountId, locked: refundCash },
      credit: { lineId: `${input.entryId}:cr`, accountId: input.principalAccountId, locked: refundCategory },
    });
  }, (entry) => saved(ctx, entry));
}
