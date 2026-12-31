import type { ScopedSimulation } from "./assistantPilotCards";
import { postAssistantPersonal, type PersonalPostingProposal, type Workspace } from "@flowbook/core";
import type { PostingReceipt } from "../ui/model/financeReadView";
import { formatDisplayMoney } from "../ui/tokens/moneyFormat";
import type { AppControllerDeps } from "./appControllerTypes";
import { confirmedPostingReview, personalPostingDate } from "./assistantPostingEvidence";
import type { AssistantTurnReply } from "./chatThread";
import { commandOf } from "./controllerSupport";
import { transitionAccountId } from "./manualEntryChoices";

function postingCommandKey(parts: readonly string[]): string {
  const text = JSON.stringify(parts);
  // FNV-1a over UTF-16LE is a stable lookup key. The transaction verifies the matched entry independently.
  let hash = 0xcbf29ce484222325n;
  const step = (byte: number) => { hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n); };
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    step(code & 255);
    step(code >>> 8);
  }
  return hash.toString(16).padStart(16, "0");
}

export async function executePersonalPosting(deps: AppControllerDeps, workspace: Workspace, decision: PersonalPostingProposal,
  utterance: string, refs: ReadonlyMap<string, string>, sentAt: string, requestId: string, active: () => boolean,
  remainingMs: number): Promise<AssistantTurnReply> {
  const paymentAccountId = refs.get(decision.accountRef);
  const date = personalPostingDate(decision, utterance, sentAt);
  if (!paymentAccountId || !date) {
    return { text: "请核对一笔已发生的人民币收支，补全日期、金额和收付账户。" };
  }
  const accounts = deps.store.listAccounts(deps.actor, workspace.id);
  const usable = accounts.ok ? accounts.value.filter(account => account.archivedAt === null && account.currency === "CNY") : [];
  const payment = usable.find(account => account.id === paymentAccountId);
  const categoryAccountId = transitionAccountId(usable, decision.direction);
  if (!payment || !categoryAccountId) return { text: "当前个人账本缺少对应人民币账户。请核对账户后重试。" };
  const review = await deps.gateway?.verifyPersonalPosting?.({ requestId, text: utterance, remainingMs });
  if (!active()) return { text: "当前状态已变化，请重新发起操作。" };
  if (!confirmedPostingReview(review ?? null, decision)) return { text: "这笔交易尚未核实，本次没有记账。" };
  const commandKey = postingCommandKey([workspace.id, deps.actor.userId, paymentAccountId, date, utterance.normalize("NFKC").trim()]);
  const save = (approvedDuplicate?: Parameters<typeof postAssistantPersonal>[2]["approvedDuplicate"]) => postAssistantPersonal(deps.store, commandOf(deps.actor, deps.logger, requestId, sentAt), {
    entryId: deps.entryId(), workspaceId: workspace.id, txDate: date, description: decision.description,
    categoryKind: decision.direction, paymentAccountId, categoryAccountId, amountMinor: decision.amountMinor,
    commandKey, approvedDuplicate,
  });
  const result = save();
  if (!result.ok) return { text: "本次没有完成记账，请在本机流水确认后重试。" };
  if (result.value.kind === "possible-duplicate") {
    const { existing } = result.value;
    const reversed = existing.status === "voided";
    return { text: reversed ? "同一天有一笔相同金额的记录已冲销。只有确实发生了另一笔交易时，才选择另记一笔。"
      : "同一账户在同一天已有同金额记录。请核对后选择是否另记一笔。",
      pendingPosting: () => {
        if (!active()) return null;
        try {
          const approved = save(existing);
          return approved.ok && approved.value.kind === "receipt" ? { entryId: approved.value.entry.id } : null;
        } catch { return null; }
      },
      financeRead: { title: reversed ? "原记录已冲销" : "可能重复的记录", source: date,
        facts: [payment.name, formatDisplayMoney(decision.amountMinor, "CNY", false, decision.direction), decision.description],
        rows: [{ id: existing.id, label: "查看原记录", parts: [], detail: "entry" }], page: 1, pageCount: 1 },
    };
  }
  const { entry, replayed, amountMinor } = result.value;
  const status = entry.approvalStatus === "voided" ? "voided" : "posted";
  const postingReceipt: PostingReceipt = { entryId: entry.id, amountMinor, currency: "CNY",
    direction: decision.direction, txDate: entry.txDate, replayed, status };
  return {
    text: status === "voided" ? "这笔记录已冲销。" : replayed ? "已找到这笔本机流水。" : "已记入本机账本。",
    postingReceipt,
    financeRead: {
      title: status === "voided" ? "已冲销的记账回执" : "本机记账回执",
      source: `${entry.txDate} · ${payment.name}`,
      facts: [`${decision.direction === "income" ? "收入" : "支出"} ${formatDisplayMoney(amountMinor, "CNY", false)}`, entry.description],
      rows: [{ id: entry.id, label: "查看、修改或撤销", parts: [], detail: "entry" }],
      page: 1, pageCount: 1,
    },
  };
}


export async function presentPersonalPosting(pending: Promise<AssistantTurnReply>, cards: Map<string, ScopedSimulation>,
  entryId: () => string, scope: string, requestId: string, done: (reason: string) => void): Promise<AssistantTurnReply> {
  const result = await pending;
  if (result.pendingPosting) {
    const id = entryId();
    const state: ScopedSimulation["state"] = { kind: "posting", status: "pending" };
    const confirm = result.pendingPosting;
    cards.set(id, { scope, requestId, state, read: () => {
      const receipt = confirm();
      if (!receipt) return null;
      state.postingEntryId = receipt.entryId;
      return "已核实并记入本机账本。";
    } });
    done("posting_possible_duplicate");
    return { ...result, card: { id, title: "核对重复交易", amountMinor: null, workspaceType: "personal", simulation: state } };
  }
  done(result.postingReceipt ? (result.postingReceipt.replayed ? "posting_replay" : "posting_saved") : "posting_clarify");
  return result;
}
