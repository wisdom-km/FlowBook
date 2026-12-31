import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import { loadEntry, postJournalEntry } from "../postJournalEntry";
import type { LedgerStore } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { buildStandardDraft } from "../standardDraft";
import type { Account, JournalEntry, JournalLine } from "../../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";
import { voidEntryInTransaction, type PostStandardInput } from "./postEntry";

export const ASSISTANT_PERSONAL_SOURCE = "assistant-personal-cny-v1";

export type AssistantPersonalStandardInput = Pick<PostStandardInput,
  "entryId" | "workspaceId" | "txDate" | "description" | "categoryKind" | "paymentAccountId" | "categoryAccountId" | "amountMinor"> & {
    readonly commandKey: string;
    readonly approvedDuplicate?: DuplicateSnapshot;
  };

interface DuplicateSnapshot {
  readonly id: string;
  readonly status: "posted" | "voided";
  readonly description: string;
  readonly categoryId: string | null;
}

export type AssistantPersonalPosting =
  | { readonly kind: "receipt"; readonly entry: JournalEntry; readonly amountMinor: number; readonly replayed: boolean }
  | { readonly kind: "possible-duplicate"; readonly existing: DuplicateSnapshot };

function internalAccount(account: Account, direction: PostStandardInput["categoryKind"]): boolean {
  return account.name === (direction === "income" ? "日常收入" : "日常支出") && !account.includeInNetWorth &&
    account.groupKind === "liquid" && account.currency === "CNY" && account.archivedAt === null &&
    account.openingBalanceMinor === 0;
}

function paymentLine(lines: readonly JournalLine[], input: AssistantPersonalStandardInput): JournalLine | undefined {
  const direction = input.categoryKind === "expense" ? "credit" : "debit";
  return lines.find(line => line.accountId === input.paymentAccountId && line.direction === direction && line.currency === "CNY");
}

export function postAssistantPersonal(
  store: LedgerStore,
  ctx: CommandContext,
  input: AssistantPersonalStandardInput,
): Result<AssistantPersonalPosting, DomainError> {
  return runCommand<AssistantPersonalPosting>(store, ctx, "standard", tx => {
    const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
    if (!workspace.ok) return workspace;
    const accounts = tx.listAccounts(ctx.actor, workspace.value.id);
    if (!accounts.ok) return accounts;
    const payment = accounts.value.find(account => account.id === input.paymentAccountId);
    const categories = accounts.value.filter(account => internalAccount(account, input.categoryKind));
    if (workspace.value.type !== "personal" || workspace.value.archivedAt !== null || workspace.value.baseCurrency !== "CNY" ||
        payment?.archivedAt !== null || payment?.currency !== "CNY" || payment?.groupKind !== "liquid" ||
        internalAccount(payment, "income") || internalAccount(payment, "expense") || categories.length !== 1 ||
        categories[0]?.id !== input.categoryAccountId || payment.id === input.categoryAccountId ||
        !/^[a-f0-9]{16}$/.test(input.commandKey)) {
      return err(domainError(REASON.workspaceForbidden, "请核对当前个人账本及人民币收付账户。"));
    }
    const entries = tx.listEntries(ctx.actor, workspace.value.id);
    if (!entries.ok) return entries;
    const fingerprint = ASSISTANT_PERSONAL_SOURCE + ":" + input.commandKey;
    const old = entries.value.find(entry => entry.importFingerprint === fingerprint);
    if (old) {
      const lines = tx.listEntryLines(ctx.actor, old.id);
      if (!lines.ok) return lines;
      const matching = paymentLine(lines.value, input);
      if (old.createdBy !== ctx.actor.userId || old.txDate !== input.txDate || old.categoryKind !== input.categoryKind ||
          matching?.amountMinor !== input.amountMinor) return err(domainError(REASON.unbalancedEntry, "原请求已有不同账本结果，请查看流水。"));
      return ok({ kind: "receipt", entry: old, amountMinor: matching.amountMinor, replayed: true });
    }
    const duplicate = input.approvedDuplicate;
    if (duplicate) {
      const current = entries.value.find(entry => entry.id === duplicate.id);
      if (!current || current.entryKind !== "standard" || current.approvalStatus !== duplicate.status ||
          (duplicate.status !== "posted" && !(duplicate.status === "voided" && current.source === ASSISTANT_PERSONAL_SOURCE)) ||
          current.description !== duplicate.description || current.categoryId !== duplicate.categoryId ||
          current.txDate !== input.txDate || current.categoryKind !== input.categoryKind) {
        return err(domainError(REASON.notFound, "待核对的原记录已变更。"));
      }
      const lines = tx.listEntryLines(ctx.actor, current.id);
      if (!lines.ok) return lines;
      if (paymentLine(lines.value, input)?.amountMinor !== input.amountMinor) {
        return err(domainError(REASON.unbalancedEntry, "待核对的收付金额已变更。"));
      }
    }
    for (const entry of entries.value) {
      // Corrections keep the superseded debit. A paraphrase must not silently post that amount again.
      if (entry.entryKind !== "standard" || entry.txDate !== input.txDate ||
          entry.categoryKind !== input.categoryKind || entry.id === duplicate?.id) continue;
      const status = entry.approvalStatus;
      if (status !== "posted" && !(status === "voided" && entry.source === ASSISTANT_PERSONAL_SOURCE)) continue;
      const lines = tx.listEntryLines(ctx.actor, entry.id);
      if (!lines.ok) return lines;
      if (paymentLine(lines.value, input)?.amountMinor === input.amountMinor) {
        return ok({ kind: "possible-duplicate", existing: {
          id: entry.id, status, description: entry.description, categoryId: entry.categoryId,
        } });
      }
    }
    const draft = buildStandardDraft(tx, ctx, { ...input, accrualPeriod: input.txDate.slice(0, 7), categoryId: null });
    if (!draft.ok) return draft;
    const posted = postJournalEntry(tx, ctx, { ...draft.value, source: ASSISTANT_PERSONAL_SOURCE, importFingerprint: fingerprint });
    return posted.ok ? ok({ kind: "receipt", entry: posted.value, amountMinor: input.amountMinor, replayed: false }) : posted;
  }, result => {
    if (result.kind === "receipt" && !result.replayed) {
      ctx.logger.info("entry_saved", ctx.requestId, LEDGER_MODULE, { entry_kind: result.entry.entryKind });
    }
  });
}

export interface AssistantAmountCorrection {
  readonly workspaceId: string;
  readonly originalId: string;
  readonly originalAmountMinor: number;
  readonly originalDescription: string;
  readonly originalCategoryId: string | null;
  readonly newAmountMinor: number;
  readonly newEntryId: string;
  readonly voidEntryId: string;
}

export function correctAssistantPersonal(
  store: LedgerStore, ctx: CommandContext, input: AssistantAmountCorrection,
): Result<JournalEntry, DomainError> {
  return runCommand(store, ctx, "standard", tx => {
    const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
    if (!workspace.ok) return workspace;
    const result = loadEntry(tx, ctx, input.workspaceId, input.originalId);
    if (!result.ok) return result;
    const original = result.value;
    if (workspace.value.type !== "personal" || workspace.value.archivedAt !== null || workspace.value.baseCurrency !== "CNY" ||
        original.source !== ASSISTANT_PERSONAL_SOURCE || original.createdBy !== ctx.actor.userId ||
        original.approvalStatus !== "posted" || original.entryKind !== "standard" || !original.categoryKind ||
        original.description !== input.originalDescription || original.categoryId !== input.originalCategoryId) {
      return err(domainError(REASON.workspaceForbidden, "原记账已变更或无法修改，请重新打开流水。"));
    }
    if (input.newAmountMinor === input.originalAmountMinor) return err(domainError(REASON.nonPositiveAmount, "金额没有变化。"));
    const lines = tx.listEntryLines(ctx.actor, original.id);
    if (!lines.ok) return lines;
    const paymentDirection = original.categoryKind === "expense" ? "credit" : "debit";
    const payment = lines.value.find(line => line.direction === paymentDirection);
    const category = lines.value.find(line => line.direction !== paymentDirection);
    if (lines.value.length !== 2 || !payment || !category || payment.currency !== "CNY" || category.currency !== "CNY" ||
        payment.amountMinor !== input.originalAmountMinor || category.amountMinor !== input.originalAmountMinor) {
      return err(domainError(REASON.unbalancedEntry, "原金额或账户已发生变化，请重新核对。"));
    }
    const replacement = buildStandardDraft(tx, ctx, {
      entryId: input.newEntryId, workspaceId: original.workspaceId, txDate: original.txDate,
      accrualPeriod: original.accrualPeriod, description: original.description, categoryId: original.categoryId, categoryKind: original.categoryKind,
      paymentAccountId: payment.accountId, categoryAccountId: category.accountId, amountMinor: input.newAmountMinor,
    });
    if (!replacement.ok) return replacement;
    const reversed = voidEntryInTransaction(tx, ctx, { workspaceId: original.workspaceId, entryId: original.id, voidEntryId: input.voidEntryId });
    if (!reversed.ok) return reversed;
    return postJournalEntry(tx, ctx, { ...replacement.value, source: ASSISTANT_PERSONAL_SOURCE, parentEntryId: original.id });
  }, () => {
    ctx.logger.info("entry_voided", ctx.requestId, LEDGER_MODULE, { entry_kind: "void" });
    ctx.logger.info("entry_saved", ctx.requestId, LEDGER_MODULE, { entry_kind: "standard" });
  });
}
