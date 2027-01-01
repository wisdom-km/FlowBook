import type { ScopedSimulation } from "./assistantPilotCards";
import { CREDIT_PRESETS, hasPostedRepayment, postAssistantPersonal, type PersonalPostingProposal, type Workspace } from "@flowbook/core";
import type { PostingReceipt } from "../ui/model/financeReadView";
import { formatDisplayMoney } from "../ui/tokens/moneyFormat";
import type { AppControllerDeps } from "./appControllerTypes";
import { confirmedPostingReview, postingEvidence } from "./assistantPostingEvidence";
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
  remainingMs: number): Promise<AssistantTurnReply & {postedAccounts?: string[]; failureCode?: string}> {
  const paymentAccountId = refs.get(decision.accountRef);
  const { date, failureCode } = postingEvidence(decision, utterance, sentAt);
  if (utterance.includes("【尾号待核对】") || utterance.includes("【同名账户待核对】")) {
    return { failureCode:"posting_identity", text:"账户名称或尾号没有唯一匹配，未记账。请核对本账本的账户名称和完整四位尾号。" };
  }
  if (!paymentAccountId || !date) {
    return { failureCode: failureCode ?? "posting_account_evidence", text: "原话与记账信息未能一致核对，请确认账户、日期和单笔人民币金额。本次未记账。" };
  }
  const accounts = deps.store.listAccounts(deps.actor, workspace.id);
  const usable = accounts.ok ? accounts.value.filter(account => account.archivedAt === null && account.currency === "CNY") : [];
  const payment = usable.find(account => account.id === paymentAccountId);
  const repayment = decision.direction === "repayment";
  const targetId = decision.creditRef && refs.get(decision.creditRef);
  const target = usable.find(row => row.id === targetId);
  const credit = repayment ? target : payment;
  const profile = credit && deps.store.readAccountProfile(deps.actor, credit.id);
  const recognized = credit?.groupKind === "liability" && profile?.ok &&
    CREDIT_PRESETS.some(preset => preset.code === profile.value.bankPresetCode);
  if (repayment ? !recognized || payment?.groupKind !== "liquid"
    : payment?.groupKind !== "liquid" && (!recognized || decision.direction !== "expense")) {
    return { text: "请核对付款账户及信用账户。还款要同时写明从哪个账户还到哪个信用账户。" };
  }
  const categoryAccountId = decision.direction === "repayment" ? target?.id : transitionAccountId(usable, decision.direction);
  if (!payment || !categoryAccountId) return { text: "当前个人账本缺少对应人民币账户。请核对账户后重试。" };
  const reviewStarted = performance.now();
  const reply = remainingMs > 0 ? await deps.gateway?.verifyPersonalPosting?.({ requestId, text: utterance, remainingMs }) : null;
  const review = performance.now() - reviewStarted < remainingMs ? reply : null;
  if (!active()) return { text: "当前状态已变化，请重新发起操作。" };
  if (!confirmedPostingReview(review ?? null, decision)) {
    if (!review && repayment && hasPostedRepayment(deps.store, deps.actor, {
      workspaceId: workspace.id, txDate: date, paymentAccountId, repaymentAccountId: categoryAccountId,
      amountMinor: decision.amountMinor,
    })) {
      return { failureCode: "posting_unverified_duplicate",
        text: "这笔还款可能重复。同一天这两个账户间已有同方向、同金额的还款。本次核验未完成，没有新增记录，请先查看流水。" };
    }
    return { failureCode: review ? "posting_review_denied" : "posting_review_incomplete", text: "这笔交易尚未核实，本次没有记账。" };
  }
  const route = repayment ? [categoryAccountId] : [];
  const label = repayment && target ? payment.name + " → " + target.name : payment.name;
  const description = repayment ? label + " 还款" : decision.description;
  const commandKey = postingCommandKey([workspace.id, deps.actor.userId, paymentAccountId, ...route, date, utterance.normalize("NFKC").trim()]);
  const save = (approvedDuplicate?: Parameters<typeof postAssistantPersonal>[2]["approvedDuplicate"]) => postAssistantPersonal(deps.store, commandOf(deps.actor, deps.logger, requestId, sentAt), {
    entryId: deps.entryId(), workspaceId: workspace.id, txDate: date, description,
    ...(decision.direction === "repayment" ? { categoryKind: null, repaymentAccountId: categoryAccountId }
      : {categoryKind: decision.direction, categoryAccountId, creditPurchase: payment.groupKind === "liability"}),
    paymentAccountId, amountMinor: decision.amountMinor,
    commandKey, approvedDuplicate,
  });
  const result = save();
  if (!result.ok) return { text: repayment ? "还款未入账，请核对付款账户、信用账户和当前欠款，金额不能超过欠款。" : "本次没有完成记账，请在本机流水确认后重试。" };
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
        facts: [label, formatDisplayMoney(decision.amountMinor, "CNY", false, decision.direction === "repayment" ? undefined : decision.direction), description],
        rows: [{ id: existing.id, label: "查看原记录", parts: [], detail: "entry" }], page: 1, pageCount: 1 },
    };
  }
  const { entry, replayed, amountMinor } = result.value;
  const status = entry.approvalStatus === "voided" ? "voided" : "posted";
  const postingReceipt: PostingReceipt = { entryId: entry.id, amountMinor, currency: "CNY",
    direction: decision.direction, txDate: entry.txDate, replayed, status };
  return {
    text: status === "voided" ? "这笔记录已冲销。" : replayed ? "已找到这笔本机流水。" :
      repayment ? "已在本机记录还款转账，未发起实际付款。" : "已记入本机账本。",
    postedAccounts: repayment ? [categoryAccountId] : [paymentAccountId],
    postingReceipt,
    financeRead: {
      title: status === "voided" ? "已冲销的记账回执" : "本机记账回执",
      source: `${entry.txDate} · ${label}`,
      facts: [`${repayment ? "还款（不重复计支出）" : decision.direction === "income" ? "收入" : "支出"} ${formatDisplayMoney(amountMinor, "CNY", false)}`, entry.description],
      rows: [{ id: entry.id, label: repayment ? "查看或撤销还款" : "查看、修改或撤销", parts: [], detail: "entry" }],
      page: 1, pageCount: 1,
    },
  };
}


export async function presentPersonalPosting(pending: ReturnType<typeof executePersonalPosting>, cards: Map<string, ScopedSimulation>,
  entryId: () => string, scope: string, requestId: string, done: (reason: string) => void, remember: (ids: string[]) => void): Promise<AssistantTurnReply> {
  const { postedAccounts, failureCode, ...result } = await pending;
  if (postedAccounts) remember(postedAccounts);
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
  done(result.postingReceipt ? (result.postingReceipt.replayed ? "posting_replay" : "posting_saved") : failureCode ?? "posting_clarify");
  return result;
}
