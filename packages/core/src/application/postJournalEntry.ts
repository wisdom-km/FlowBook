import { readAssetBalances, valueAssetBalances } from "./useCases/calculateAssets";
import type { CommandContext } from "./commandContext";
import type { LedgerTx } from "./ports/ledgerStore";
import { draftLine } from "../domain/draftLine";
import { assertBalanced, assertPositiveMinor } from "../domain/doubleEntry";
import type { LockedAmount } from "../domain/fxLock";
import type {
  Account,
  CategoryKind,
  Direction,
  DraftEntry,
  DraftLine,
  EntryKind,
  JournalEntry,
  JournalLine,
} from "../domain/ledgerTypes";
import { addMinor, subtractMinor } from "../domain/money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../domain/result";

export interface PairSpec {
  readonly importFingerprint?: string;
  readonly entryId: string;
  readonly workspaceId: string;
  readonly entryKind: EntryKind;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly categoryId: string | null;
  readonly categoryKind: CategoryKind | null;
  readonly source: string | null;
  readonly linkedEntryId: string | null;
  readonly parentEntryId: string | null;
  readonly debit: { readonly lineId: string; readonly accountId: string; readonly locked: LockedAmount };
  readonly credit: { readonly lineId: string; readonly accountId: string; readonly locked: LockedAmount };
  readonly debitTaxRateBps?: number | null;
  readonly debitTaxAmountMinor?: number | null;
}

function rejectLine(line: DraftLine): Result<void, DomainError> {
  const amount = assertPositiveMinor(line.amountMinor, "amountMinor");
  if (!amount.ok) {
    return amount;
  }
  if (!Number.isSafeInteger(line.exchangeRateE6) || line.exchangeRateE6 <= 0) {
    return err(domainError(REASON.rateNotPositive, "汇率必须是正整数。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  if (line.taxAmountMinor !== null && (!Number.isSafeInteger(line.taxAmountMinor) || line.taxAmountMinor < 0)) {
    return err(domainError(REASON.moneyNotInteger, "税额必须是大于等于 0 的整数。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  return ok(undefined);
}

function accountForLine(
  tx: LedgerTx,
  ctx: CommandContext,
  workspaceId: string,
  line: DraftLine,
): Result<Account, DomainError> {
  const account = tx.getAccount(ctx.actor, line.accountId);
  if (!account.ok) {
    return account;
  }
  if (account.value.workspaceId !== workspaceId) {
    return err(domainError(REASON.workspaceForbidden, "分录行账户不属于该工作区。见 ARCHITECTURE.md 第 8 节。"));
  }
  if (account.value.archivedAt !== null) {
    return err(domainError(REASON.archivedAccount, "已归档账户禁止写入。见 PRD.md 第 7 节。"));
  }
  if (account.value.currency !== line.currency) {
    return err(domainError(REASON.currencyMismatch, "分录行币种必须与账户币种一致。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  return account;
}

export function postJournalEntry(
  tx: LedgerTx,
  ctx: CommandContext,
  draft: DraftEntry,
): Result<JournalEntry, DomainError> {
  const workspace = tx.getWorkspace(ctx.actor, draft.workspaceId);
  if (!workspace.ok) {
    return workspace;
  }
  const locked = tx.isPeriodLocked(ctx.actor, draft.workspaceId, draft.accrualPeriod);
  if (!locked.ok) {
    return locked;
  }
  if (locked.value) {
    return err(domainError(REASON.periodLocked, "已封账月份禁止写入。见 PRD.md 第 7 节。"));
  }
  const balanced = assertBalanced(draft.lines);
  if (!balanced.ok) {
    return balanced;
  }
  for (const line of draft.lines) {
    const lineOk = rejectLine(line);
    if (!lineOk.ok) {
      return lineOk;
    }
    const account = accountForLine(tx, ctx, draft.workspaceId, line);
    if (!account.ok) {
      return account;
    }
  }
  const entry: JournalEntry = {
    id: draft.id,
    workspaceId: draft.workspaceId,
    entryKind: draft.entryKind,
    approvalStatus: draft.approvalStatus ?? "posted",
    txDate: draft.txDate,
    accrualPeriod: draft.accrualPeriod,
    description: draft.description,
    categoryId: draft.categoryId,
    categoryKind: draft.categoryKind,
    source: draft.source,
    importFingerprint: draft.importFingerprint ?? null,
    linkedEntryId: draft.linkedEntryId,
    parentEntryId: draft.parentEntryId,
    lockedAt: null,
    createdBy: ctx.actor.userId,
    approvedBy: null,
  };
  tx.insertEntry(entry);
  for (const line of draft.lines) {
    const stored: JournalLine = { ...line, entryId: entry.id };
    tx.insertLine(stored);
  }
  // Reject unsafe running balances within the same transaction as the journal lines.
  const balances = readAssetBalances(tx,ctx.actor,draft.workspaceId);
  if (!balances.ok) return balances;
  valueAssetBalances(balances.value);
  return ok(entry);
}

export function loadEntry(
  tx: LedgerTx,
  ctx: CommandContext,
  workspaceId: string,
  entryId: string,
): Result<JournalEntry, DomainError> {
  const entries = tx.listEntries(ctx.actor, workspaceId);
  if (!entries.ok) {
    return entries;
  }
  const found = entries.value.find((entry) => entry.id === entryId);
  if (!found) {
    return err(domainError(REASON.notFound, "分录不存在。"));
  }
  return ok(found);
}

export function requireOpenOriginal(
  tx: LedgerTx,
  ctx: CommandContext,
  workspaceId: string,
  entryId: string,
): Result<JournalEntry, DomainError> {
  const loaded = loadEntry(tx, ctx, workspaceId, entryId);
  if (!loaded.ok) {
    return loaded;
  }
  if (loaded.value.approvalStatus === "voided") {
    return err(domainError(REASON.alreadyVoided, "已冲销的原单不能再核销或退款。"));
  }
  return loaded;
}

export function openPrincipal(
  tx: LedgerTx,
  ctx: CommandContext,
  workspaceId: string,
  entryId: string,
  accountId: string,
): Result<number, DomainError> {
  const original = requireOpenOriginal(tx, ctx, workspaceId, entryId);
  if (!original.ok) {
    return original;
  }
  const lines = tx.listEntryLines(ctx.actor, entryId);
  if (!lines.ok) {
    return lines;
  }
  const principal = lines.value.find((line) => line.accountId === accountId);
  if (!principal) {
    return err(domainError(REASON.notFound, "原分录没有对应账户行。"));
  }
  const links = tx.listSettlementLinks(ctx.actor, workspaceId);
  if (!links.ok) {
    return links;
  }
  let settled = 0;
  for (const link of links.value) {
    if (link.toEntryId === entryId) {
      settled = addMinor(settled, link.amountMinor);
    }
  }
  return ok(subtractMinor(principal.amountMinor, settled));
}

export function postBalancedPair(tx: LedgerTx, ctx: CommandContext, spec: PairSpec): Result<JournalEntry, DomainError> {
  const debit: DraftLine = draftLine(
    spec.debit.lineId,
    spec.debit.accountId,
    "debit" satisfies Direction,
    spec.debit.locked,
    spec.debitTaxRateBps ?? null,
    spec.debitTaxAmountMinor ?? null,
  );
  const credit = draftLine(spec.credit.lineId, spec.credit.accountId, "credit", spec.credit.locked);
  return postJournalEntry(tx, ctx, {
    id: spec.entryId,
    workspaceId: spec.workspaceId,
    entryKind: spec.entryKind,
    txDate: spec.txDate,
    accrualPeriod: spec.accrualPeriod,
    description: spec.description,
    categoryId: spec.categoryId,
    categoryKind: spec.categoryKind,
    source: spec.source,
    importFingerprint: spec.importFingerprint ?? null,
    linkedEntryId: spec.linkedEntryId,
    parentEntryId: spec.parentEntryId,
    lines: [debit, credit],
  });
}
