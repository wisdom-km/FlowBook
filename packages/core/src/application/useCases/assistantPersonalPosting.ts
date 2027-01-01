import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import { loadEntry, postJournalEntry } from "../postJournalEntry";
import type { LedgerReader, LedgerStore } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { buildStandardDraft } from "../standardDraft";
import type { Account, JournalEntry, JournalLine } from "../../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";
import { nativeBalance } from "../../domain/accountBalance";
import { transferInTransaction, voidEntryInTransaction, type PostStandardInput } from "./postEntry";

export const ASSISTANT_PERSONAL_SOURCE = "assistant-personal-cny-v1";

export type AssistantPersonalStandardInput = Pick<PostStandardInput,
  "entryId" | "workspaceId" | "txDate" | "description" | "paymentAccountId" | "amountMinor"> & (
    | { categoryKind: PostStandardInput["categoryKind"]; categoryAccountId: string; creditPurchase?: boolean }
    | { categoryKind: null; repaymentAccountId: string }
  ) & {
    readonly commandKey: string;
    readonly approvedDuplicate?: DuplicateSnapshot;
  };

interface DuplicateSnapshot {
  readonly group?: readonly string[];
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

type PaymentIdentity = Pick<AssistantPersonalStandardInput, "categoryKind" | "paymentAccountId" | "amountMinor">
  & { readonly repaymentAccountId?: string };

function paymentLine(lines: readonly JournalLine[], input: PaymentIdentity): JournalLine | undefined {
  if (input.categoryKind === null && (lines.length !== 2 || !lines.some(line =>
    line.accountId === input.repaymentAccountId && line.direction === "debit" &&
    line.amountMinor === input.amountMinor && line.currency === "CNY"))) return undefined;
  const direction = input.categoryKind === "income" ? "debit" : "credit";
  return lines.find(line => line.accountId === input.paymentAccountId && line.direction === direction && line.currency === "CNY");
}

// A failed review can only produce a read-only warning, never an approval snapshot.
export function hasPostedRepayment(
  store: LedgerReader, actor: CommandContext["actor"],
  input: { workspaceId: string; txDate: string; paymentAccountId: string; repaymentAccountId: string; amountMinor: number },
): boolean {
  const workspace = store.getWorkspace(actor, input.workspaceId);
  if (!workspace.ok || workspace.value.type !== "personal" || workspace.value.archivedAt !== null ||
      workspace.value.baseCurrency !== "CNY") return false;
  const entries = store.listEntries(actor, input.workspaceId);
  if (!entries.ok) return false;
  return entries.value.some(entry => {
    if (entry.entryKind !== "transfer" || entry.categoryKind !== null ||
        entry.approvalStatus !== "posted" || entry.txDate !== input.txDate) return false;
    const lines = store.listEntryLines(actor, entry.id);
    return lines.ok && paymentLine(lines.value, { ...input, categoryKind: null })?.amountMinor === input.amountMinor;
  });
}

export function postAssistantPersonal(
  store: LedgerStore,
  ctx: CommandContext,
  input: AssistantPersonalStandardInput,
): Result<AssistantPersonalPosting, DomainError> {
  const kind = input.categoryKind === null ? "transfer" : "standard";
  return runCommand<AssistantPersonalPosting>(store, ctx, kind, tx => {
    const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
    if (!workspace.ok) return workspace;
    const accounts = tx.listAccounts(ctx.actor, workspace.value.id);
    if (!accounts.ok) return accounts;
    const payment = accounts.value.find(account => account.id === input.paymentAccountId);
    const target = input.categoryKind === null ? accounts.value.find(a => a.id === input.repaymentAccountId) : undefined;
    const category = input.categoryKind;
    const categories = category && accounts.value.filter(account => internalAccount(account, category));
    const purchase = input.categoryKind === "expense" && input.creditPurchase;
    const validPair = input.categoryKind === null
      ? target?.groupKind === "liability" && target.archivedAt === null && target.currency === "CNY"
      : categories?.length === 1 && categories[0]?.id === input.categoryAccountId && payment?.id !== input.categoryAccountId;
    if (workspace.value.type !== "personal" || workspace.value.archivedAt !== null || workspace.value.baseCurrency !== "CNY" ||
        payment?.archivedAt !== null || payment?.currency !== "CNY" || payment?.groupKind !== (purchase ? "liability" : "liquid") ||
        internalAccount(payment, "income") || internalAccount(payment, "expense") || !validPair ||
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
      if (old.entryKind !== kind || old.createdBy !== ctx.actor.userId || old.txDate !== input.txDate || old.categoryKind !== input.categoryKind ||
          matching?.amountMinor !== input.amountMinor) return err(domainError(REASON.unbalancedEntry, "原请求已有不同账本结果，请查看流水。"));
      return ok({ kind: "receipt", entry: old, amountMinor: matching.amountMinor, replayed: true });
    }
    const duplicate = input.approvedDuplicate;
    if (duplicate) {
      const current = entries.value.find(entry => entry.id === duplicate.id);
      if (!current || current.entryKind !== kind || current.approvalStatus !== duplicate.status ||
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
    const matches: DuplicateSnapshot[] = [];
    for (const entry of entries.value) {
      // Corrections keep the superseded debit. A paraphrase must not silently post that amount again.
      if (entry.entryKind !== kind || entry.txDate !== input.txDate ||
          entry.categoryKind !== input.categoryKind) continue;
      const status = entry.approvalStatus;
      if (status !== "posted" && !(status === "voided" && entry.source === ASSISTANT_PERSONAL_SOURCE)) continue;
      const lines = tx.listEntryLines(ctx.actor, entry.id);
      if (!lines.ok) return lines;
      if (paymentLine(lines.value, input)?.amountMinor === input.amountMinor) {
        matches.push({ id: entry.id, status, description: entry.description, categoryId: entry.categoryId });
      }
    }
    const first = matches[0];
    const group = matches.map(m => JSON.stringify([m.id,m.status,m.description,m.categoryId])).sort();
    if (first && !duplicate) return ok({kind:"possible-duplicate",existing:{...first,group}});
    if (duplicate && (duplicate.group ? JSON.stringify(duplicate.group) !== JSON.stringify(group) :
        matches.length !== 1 || first?.id !== duplicate.id)) {
      return err(domainError(REASON.notFound,"相同金额的流水已变化，请重新核对。"));
    }
    if (input.categoryKind === null) {
      if (!target) return err(domainError(REASON.notFound, "未找到待还账户。"));
      const lines = tx.listAccountLines(ctx.actor, target.id);
      if (!lines.ok) return lines;
      if (input.amountMinor > nativeBalance(target, lines.value)) {
        return err(domainError(REASON.unbalancedEntry, "还款超过本机记录的当前欠款，请先核对期初欠款和流水。"));
      }
      const posted = transferInTransaction(tx, ctx, { entryId: input.entryId, workspaceId: input.workspaceId,
        txDate: input.txDate, accrualPeriod: input.txDate.slice(0,7), description: input.description,
        fromAccountId: payment.id, toAccountId: target.id, fromAmountMinor: input.amountMinor, toAmountMinor: input.amountMinor },
        { source: ASSISTANT_PERSONAL_SOURCE, importFingerprint: fingerprint });
      return posted.ok ? ok({ kind: "receipt", entry: posted.value, amountMinor: input.amountMinor, replayed: false }) : posted;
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
    const peers = tx.listEntries(ctx.actor,original.workspaceId);
    if (!peers.ok) return peers;
    for (const candidate of peers.value) {
      if (candidate.id === original.id || candidate.entryKind !== "standard" || candidate.txDate !== original.txDate ||
          candidate.approvalStatus !== "posted" || candidate.categoryKind !== original.categoryKind) continue;
      const other = tx.listEntryLines(ctx.actor,candidate.id);
      if (!other.ok) return other;
      if (other.value.some(l => l.accountId === payment.accountId && l.direction === paymentDirection &&
          l.amountMinor === input.newAmountMinor)) {
        return err(domainError(REASON.unbalancedEntry,"该账户当天已有同方向同金额流水，请先核对后再更正。"));
      }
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

// The preview identifies a single immutable transfer. Never resolve "latest" again at confirmation.
export function changeAssistantRepayment(store: LedgerStore, ctx: CommandContext, input: {
  workspaceId:string; entryId:string; payer:string; target:string; date:string; old:number; amount:number|null;
  voidId:string; replacementId:string; description:string;
}) {
  return runCommand(store, ctx, "transfer", tx => {
    const reject = () => err(domainError(REASON.unbalancedEntry, "还款已变化、重复或金额超限。"));
    const ws = tx.getWorkspace(ctx.actor,input.workspaceId);
    if (!ws.ok || ws.value.type !== "personal" || ws.value.archivedAt || ws.value.baseCurrency !== "CNY") return reject();
    const entries = tx.listEntries(ctx.actor,input.workspaceId);
    const accounts = tx.listAccounts(ctx.actor,input.workspaceId);
    if (!entries.ok || !accounts.ok) return reject();
    const original = entries.value.find(e=>e.id===input.entryId);
    const from = accounts.value.find(a=>a.id===input.payer);
    const to = accounts.value.find(a=>a.id===input.target);
    if (!original || original.entryKind!=="transfer" || original.source!==ASSISTANT_PERSONAL_SOURCE ||
        original.approvalStatus!=="posted" || original.createdBy!==ctx.actor.userId || original.txDate!==input.date ||
        original.description!==input.description || from?.groupKind!=="liquid" || to?.groupKind!=="liability" ||
        from.archivedAt || to.archivedAt || from.currency!=="CNY" || to.currency!=="CNY") return reject();
    const matches = (id:string, amount:number) => {
      const l = tx.listEntryLines(ctx.actor,id);
      return l.ok && l.value.length===2 && l.value.every(v=>v.currency==="CNY" && v.amountMinor===amount)
        && l.value.some(v=>v.direction==="credit" && v.accountId===from.id)
        && l.value.some(v=>v.direction==="debit" && v.accountId===to.id);
    };
    if (!matches(original.id,input.old)) return reject();
    const amount = input.amount;
    if (amount!==null) {
      const lines=tx.listAccountLines(ctx.actor,to.id);
      if (!lines.ok || !Number.isSafeInteger(amount) || amount<=0 || amount===input.old ||
          amount-input.old>nativeBalance(to,lines.value)) return reject();
      for (const e of entries.value) {
        if (e.entryKind!=="transfer" || e.approvalStatus!=="posted" || e.txDate!==original.txDate) continue;
        const check=tx.listEntryLines(ctx.actor,e.id);
        if (!check.ok || matches(e.id,amount)) return reject();
      }
    }
    const reversed=voidEntryInTransaction(tx,ctx,{workspaceId:input.workspaceId,entryId:original.id,voidEntryId:input.voidId});
    if (!reversed.ok || amount===null) return reversed;
    return transferInTransaction(tx,ctx,{workspaceId:input.workspaceId,entryId:input.replacementId,
      fromAccountId:from.id,toAccountId:to.id,fromAmountMinor:amount,toAmountMinor:amount,
      txDate:original.txDate,accrualPeriod:original.accrualPeriod,description:original.description},
      {source:ASSISTANT_PERSONAL_SOURCE,importFingerprint:ASSISTANT_PERSONAL_SOURCE+":replace:"+original.id,parentEntryId:original.id});
  }, () => {
    ctx.logger.info("entry_voided",ctx.requestId,LEDGER_MODULE,{entry_kind:"void"});
    if(input.amount!==null) ctx.logger.info("entry_saved",ctx.requestId,LEDGER_MODULE,{entry_kind:"transfer"});
  });
}
