import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import { loadEntry, postBalancedPair, postJournalEntry } from "../postJournalEntry";
import type { LedgerStore, LedgerTx } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { buildStandardDraft } from "../standardDraft";
import { lockActualSettlement } from "../../domain/fxLock";
import type { CategoryKind, DraftEntry, JournalEntry } from "../../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";

export interface SplitInput {
  readonly lineId: string;
  readonly accountId: string;
  readonly amountMinor: number;
}

export interface PostStandardInput {
  readonly entryId: string;
  readonly workspaceId: string;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly categoryKind: CategoryKind;
  readonly categoryId: string | null;
  readonly paymentAccountId: string;
  readonly categoryAccountId: string;
  readonly amountMinor: number;
  readonly settledAmountMinor?: number;
  readonly exchangeRateE6?: number;
  readonly splits?: readonly SplitInput[];
  readonly netMinor?: number;
  readonly taxMinor?: number;
  readonly grossMinor?: number;
  readonly taxRateBps?: number;
}

export interface PostTransferInput {
  readonly entryId: string;
  readonly workspaceId: string;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly fromAmountMinor: number;
  readonly toAmountMinor: number;
}

export interface VoidEntryInput {
  readonly workspaceId: string;
  readonly entryId: string;
  readonly voidEntryId: string;
}

function saved(ctx: CommandContext, entry: JournalEntry): void {
  ctx.logger.info("entry_saved", ctx.requestId, LEDGER_MODULE, { entry_kind: entry.entryKind });
}

export function postStandard(
  store: LedgerStore,
  ctx: CommandContext,
  input: PostStandardInput,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, "standard", (tx) => {
    const draft = buildStandardDraft(tx, ctx, input);
    if (!draft.ok) {
      return draft;
    }
    return postJournalEntry(tx, ctx, draft.value);
  }, (entry) => saved(ctx, entry));
}

export function postTransfer(
  store: LedgerStore,
  ctx: CommandContext,
  input: PostTransferInput,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, "transfer", tx => transferInTransaction(tx, ctx, input), entry => saved(ctx, entry));
}

export function transferInTransaction(tx: LedgerTx, ctx: CommandContext, input: PostTransferInput,
  provenance?: {source: string; importFingerprint: string; parentEntryId?: string}): Result<JournalEntry, DomainError> {
    const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
    const from = tx.getAccount(ctx.actor, input.fromAccountId);
    const to = tx.getAccount(ctx.actor, input.toAccountId);
    if (!workspace.ok) {
      return workspace;
    }
    if (!from.ok) {
      return from;
    }
    if (!to.ok) {
      return to;
    }
    const locked = lockActualSettlement(
      input.toAmountMinor,
      to.value.currency,
      input.fromAmountMinor,
      from.value.currency,
      workspace.value.baseCurrency,
    );
    if (!locked.ok) {
      return locked;
    }
    return postBalancedPair(tx, ctx, {
      entryId: input.entryId,
      workspaceId: input.workspaceId,
      entryKind: "transfer",
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      categoryId: null,
      categoryKind: null,
      source: provenance?.source ?? null,
      importFingerprint: provenance?.importFingerprint,
      parentEntryId: provenance?.parentEntryId ?? null,
      linkedEntryId: null,
      debit: { lineId: `${input.entryId}:to`, accountId: to.value.id, locked: locked.value.priced },
      credit: { lineId: `${input.entryId}:from`, accountId: from.value.id, locked: locked.value.settled },
    });
}

export function postManualEntry(
  store: LedgerStore,
  ctx: CommandContext,
  draft: DraftEntry,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, draft.entryKind, (tx) => postJournalEntry(tx, ctx, draft), (entry) => saved(ctx, entry));
}

export function voidEntry(
  store: LedgerStore,
  ctx: CommandContext,
  input: VoidEntryInput,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, "void", tx => voidEntryInTransaction(tx, ctx, input), () => {
    ctx.logger.info("entry_voided", ctx.requestId, LEDGER_MODULE, { entry_kind: "void" });
  });
}

export function voidEntryInTransaction(
  tx: LedgerTx,
  ctx: CommandContext,
  input: VoidEntryInput,
): Result<JournalEntry, DomainError> {
  const original = loadEntry(tx, ctx, input.workspaceId, input.entryId);
  if (!original.ok) {
    return original;
  }
  if (original.value.approvalStatus === "voided" || original.value.entryKind === "void") {
    return err(domainError(REASON.alreadyVoided, "原分录已冲销，禁止再次抹除。见 PRD.md 第 7 节。"));
  }
  if (original.value.lockedAt !== null) {
    return err(domainError(REASON.periodLocked, "已封账分录禁止修改。见 PRD.md 第 7 节。"));
  }
  if (original.value.linkedEntryId !== null) {
    return err(domainError(REASON.workspaceForbidden, "这笔流水关联另一账本，不能单独冲销。"));
  }
  const entries = tx.listEntries(ctx.actor, input.workspaceId);
  if (!entries.ok) return entries;
  if (entries.value.some(item => item.parentEntryId === original.value.id && item.entryKind !== "void" &&
      item.approvalStatus !== "voided" && item.approvalStatus !== "rejected")) {
    return err(domainError(REASON.openAmountExceeded, "这笔流水有关联退款或核销，请先处理关联流水。"));
  }
  const lines = tx.listEntryLines(ctx.actor, original.value.id);
  if (!lines.ok) {
    return lines;
  }
  const reversed = lines.value.map((line) => ({
    ...line,
    id: `${input.voidEntryId}:${line.id}`,
    direction: line.direction === "debit" ? "credit" : "debit",
  })) satisfies DraftEntry["lines"];
  const posted = postJournalEntry(tx, ctx, {
    id: input.voidEntryId,
    workspaceId: original.value.workspaceId,
    entryKind: "void",
    txDate: original.value.txDate,
    accrualPeriod: original.value.accrualPeriod,
    description: original.value.description,
    categoryId: null,
    categoryKind: null,
    source: null,
    linkedEntryId: null,
    parentEntryId: original.value.id,
    lines: reversed,
  });
  if (!posted.ok) {
    return posted;
  }
  tx.updateEntry({ ...original.value, approvalStatus: "voided" });
  return posted;
}

export function lockAccrualPeriod(
  store: LedgerStore,
  ctx: CommandContext,
  workspaceId: string,
  accrualPeriod: string,
): Result<{ readonly count: number }, DomainError> {
  return runCommand(store, ctx, "period_lock", (tx) => {
    const workspace = tx.getWorkspace(ctx.actor, workspaceId);
    if (!workspace.ok) {
      return workspace;
    }
    const already = tx.isPeriodLocked(ctx.actor, workspaceId, accrualPeriod);
    if (!already.ok) {
      return already;
    }
    if (already.value) {
      return err(domainError(REASON.periodLocked, "该月份已封账。见 PRD.md 第 7 节。"));
    }
    const entries = tx.listEntries(ctx.actor, workspaceId);
    if (!entries.ok) {
      return entries;
    }
    const count = entries.value.filter((entry) => entry.accrualPeriod === accrualPeriod).length;
    tx.lockPeriod({ workspaceId, accrualPeriod, lockedAt: ctx.nowIso });
    return ok({ count });
  }, (value) => {
    ctx.logger.info("period_locked", ctx.requestId, LEDGER_MODULE, { count: value.count });
  });
}
