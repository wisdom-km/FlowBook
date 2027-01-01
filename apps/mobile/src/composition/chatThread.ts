import {
  ASSISTANT_PERSONAL_SOURCE,
  SUPPORTED_CURRENCIES,
  chatQuickReply,
  runAssistantTurn,
  type StreamDelta,
  type Workspace,
  type WorkspaceType,
} from "@flowbook/core";
import { formatDisplayMoney } from "../ui/tokens/moneyFormat";
import { OFFLINE_AI_MESSAGE, chatMessage, type ChatCardModel, type ChatMessageModel, type ScreenFailure } from "../ui/model/core5Models";
import type { FinanceReadView, PostingReceipt } from "../ui/model/financeReadView";
import type { FinancialReminderAction } from "../ui/model/dailyModels";
import type { ChatSlice } from "./appLedger";
import { thinkGearOf } from "./appearanceOps";
import { recordChatTurn, type ChatSelection } from "./chatHistory";
import type { AppControllerDeps } from "./appControllerTypes";
import { cachedRatesFor, refreshRatesInBackground } from "./assetRead";
import { calendarQuery, financeDay } from "./controllerSupport";
import { describesUnsettledPayment, explicitForeignPayment, foreignPaymentAccount } from "./assistantForeignPayment";
import { draftAccounts, draftMatchesStatement, validDraftDate } from "./assistantDraftAccounts";
import { readEntryDetail } from "./ledgerQuery";
import type { InvoiceConfirmInput } from "./invoicePost";

export interface StoredCard {
  readonly simulation?: {
    status: NonNullable<ChatCardModel["simulation"]>; kind?: "account" | "reminder" | "posting"; result?: string;
    postingEntryId?: string; reminderCandidate?: string; reminderAction?: ChatCardModel["reminderAction"];
  };
  readonly suggestedTime?: true;
  readonly needsFutureTime?: true;
  readonly currency?: Workspace["baseCurrency"];
  readonly direction?: "income" | "expense";
  readonly id: string;
  readonly title: string;
  readonly amountMinor: number | null;
  readonly workspaceType: WorkspaceType | null;
}

export interface StoredTurn {
  readonly postingEntryId?: string;
  readonly postingReceipt?: PostingReceipt;
  readonly financeRead?: FinanceReadView;
  readonly financialReminder?: FinancialReminderAction;
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly alert: string | null;
  readonly cards: readonly StoredCard[];
  readonly degraded: boolean;
  readonly thinking: string | null;
  readonly thoughtSeconds: number;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

export function removeThreadCard(thread: readonly StoredTurn[], cardId: string): StoredTurn[] {
  return thread.map((turn) => {
    const cards = turn.cards.filter((card) => card.id !== cardId);
    return cards.length === 0 && turn.cards.length && turn.text.startsWith("识别出 ")
      ? { ...turn, cards, alert: null, text: "本组草稿已移出当前待确认列表，请查看流水或目标账本。" } : { ...turn, cards };
  });
}

export function storedTurns(
  turns: readonly { readonly role: string; readonly text: string; readonly thinking?: string; readonly thoughtSeconds?: number; readonly postingEntryId?: string }[],
  entryId: () => string,
): StoredTurn[] {
  const stored: StoredTurn[] = [];
  for (const turn of turns) {
    if (turn.role !== "user" && turn.role !== "assistant") {
      continue;
    }
    if (turn.role === "assistant" && turn.text.trim().length === 0) {
      continue;
    }
    const thinking = typeof turn.thinking === "string" && turn.thinking.trim().length > 0 ? turn.thinking.trim() : null;
    const thoughtSeconds = typeof turn.thoughtSeconds === "number" ? turn.thoughtSeconds : 0;
    const historical = turn.role === "assistant" && /^识别出 [1-5] 张草稿。(请点卡片或顶部「待确认」入账。|有的更像另一类账本，请点卡片核对，不会自动切换账本。)$/.test(turn.text);
    const text = historical ? "历史识票记录。当前状态请以待确认列表和流水为准。" : turn.text;
    stored.push({ id: entryId(), role: turn.role, text, postingEntryId: turn.role === "assistant" ? turn.postingEntryId : undefined, alert: null, cards: [], degraded: false, thinking, thoughtSeconds });
  }
  return stored;
}

export function presentTurn(turn: StoredTurn, hidden: boolean, currency: Workspace["baseCurrency"]): ChatMessageModel {
  return chatMessage({
    id: turn.id,
    financialReminder: hidden ? undefined : turn.financialReminder,
    financeRead: hidden ? undefined : turn.financeRead,
    postingReceipt: hidden ? undefined : turn.postingReceipt,
    role: turn.role,
    text: turn.text,
    alert: turn.alert,
    degraded: turn.degraded,
    thinking: turn.thinking,
    thoughtSeconds: turn.thoughtSeconds,
    cards: turn.cards.map((card) => ({
      id: card.id,
      title: card.title,
      ...(card.simulation ? { simulation: card.simulation.status, toolKind: card.simulation.kind,
        reminderAction: card.simulation.reminderAction,
        postingEntryId: hidden ? undefined : card.simulation.postingEntryId,
        reminderCandidate: hidden ? undefined : card.simulation.reminderCandidate,
        toolResult: (hidden && card.simulation.kind) || card.simulation.reminderCandidate ? undefined : card.simulation.result } : {}),
      amountLabel: card.amountMinor === null ? "" : formatDisplayMoney(card.amountMinor, card.currency ?? currency, hidden, card.direction),
    })),
  });
}

export function presentThread(turns: readonly StoredTurn[], hidden: boolean, workspace: Workspace, deps: AppControllerDeps): ChatMessageModel[] {
  const entries = !hidden && turns.some(turn => turn.postingEntryId || turn.postingReceipt)
    ? deps.store.listEntries(deps.actor, workspace.id) : undefined;
  const receipts = new Map(entries?.ok ? entries.value.filter(entry =>
    entry.source === ASSISTANT_PERSONAL_SOURCE && entry.createdBy === deps.actor.userId).map(entry => [entry.id, entry]) : []);
  return turns.map((turn) => {
    const id = turn.postingReceipt?.entryId ?? turn.postingEntryId;
    if (!id || hidden) return presentTurn(turn, hidden, workspace.baseCurrency);
    const entry = receipts.get(id);
    const detail = entry && readEntryDetail(deps.store, deps.actor, workspace.id, id, null, "");
    const repayment = entry?.entryKind === "transfer" && entry.source === ASSISTANT_PERSONAL_SOURCE;
    if (!entry || (!entry.categoryKind && !repayment) || !detail?.ok || detail.currency !== "CNY") {
      return presentTurn({ ...turn, postingReceipt: undefined, financeRead: undefined,
        text: "请在当前账本的流水核对这笔记录。" }, hidden, workspace.baseCurrency);
    }
    const posted = detail.voided ? "voided" : "posted";
    const payment = detail.lines.find(line => line.direction === (entry.categoryKind === "income" ? "debit" : "credit"));
    return presentTurn({ ...turn, text: detail.voided ? "原分录已冲销。" : turn.text, postingReceipt: {
      entryId: id, amountMinor: detail.amountMinor, currency: "CNY", direction: entry.categoryKind ?? "repayment", txDate: detail.txDate,
      status: posted, replayed: turn.postingReceipt?.replayed ?? false,
    }, financeRead: {
      title: detail.voided ? "已冲销的记账回执" : "本机记账回执",
      source: repayment ? [detail.txDate, payment?.accountName, "→", detail.lines.find(l => l.direction === "debit")?.accountName].join(" ") : payment ? `${detail.txDate} · ${payment.accountName}` : detail.txDate,
      facts: [repayment ? "还款（不重复计支出） " + formatDisplayMoney(detail.amountMinor, "CNY", false)
          : formatDisplayMoney(detail.amountMinor, "CNY", false, entry.categoryKind ?? undefined), detail.description],
      rows: [{ id, label: detail.voided ? "查看原记录" : repayment ? "查看或撤销还款" : "查看、修改或撤销", parts: [], detail: "entry" }],
      page: 1, pageCount: 1,
    } }, hidden, workspace.baseCurrency);
  });
}

export interface AssistantTurnReply {
  readonly pendingPosting?: () => { readonly entryId: string } | null;
  readonly postingReceipt?: PostingReceipt;
  readonly financeRead?: FinanceReadView;
  readonly text: string;
  readonly card?: StoredCard;
  readonly financialReminder?: FinancialReminderAction;
}

export interface AssistantTurnDiagnostic {
  readonly requestId: string;
  readonly responseDone: () => void;
}

export async function sendAssistantMessage(input: {
  readonly deps: AppControllerDeps;
  readonly workspace: Workspace;
  readonly threads: Map<string, StoredTurn[]>;
  readonly suggestions: Map<string, InvoiceConfirmInput>;
  readonly calendar: ChatSlice["calendar"];
  readonly hidden: boolean;
  readonly text: string;
  readonly selection: ChatSelection;
  readonly reminder?: (workspace: Workspace, text: string) => Promise<{ card?: StoredCard | null; text?: string } | undefined>;
  readonly tool?: (diagnostic?: AssistantTurnDiagnostic) => Promise<AssistantTurnReply | null>;
  readonly scopeValid?: () => boolean;
  readonly onDelta?: (delta: StreamDelta) => void;
}): Promise<ChatMessageModel | ScreenFailure> {
  const { deps, workspace } = input;
  const started = deps.assistantTiming ? performance.now() : undefined;
  const requestId = deps.requestId();
  const history = (input.threads.get(workspace.id) ?? []).filter((turn) => !turn.degraded).map((turn) => ({ role: turn.role, text: turn.text }));
  const thread = [...(input.threads.get(workspace.id) ?? [])];
  thread.push({ id: deps.entryId(), role: "user", text: input.text, alert: null, cards: [], degraded: false, thinking: null, thoughtSeconds: 0 });
  input.threads.set(workspace.id, thread);
  await recordChatTurn(deps, input.selection, workspace.id, "user", input.text, { valid: input.scopeValid });
  if (input.scopeValid && !input.scopeValid()) {
    return presentTurn({ id:deps.entryId(),role:"assistant",text:"账本或会话已变化，请重新发送。",
      alert:null,cards:[],degraded:true,thinking:null,thoughtSeconds:0 },true,workspace.baseCurrency);
  }
  deps.chat.getState().setDraft(workspace.id, "");
  const show = async (turn: StoredTurn): Promise<ChatMessageModel> => {
    if (input.scopeValid && !input.scopeValid()) return presentTurn(turn, true, workspace.baseCurrency);
    thread.push(turn);
    input.threads.set(workspace.id, thread);
    if (!turn.degraded) {
      await recordChatTurn(deps, input.selection, workspace.id, "assistant", turn.text, {
        thinking: turn.thinking ?? "",
        thoughtSeconds: turn.thoughtSeconds,
        postingEntryId: turn.postingReceipt?.entryId,
        valid: input.scopeValid,
      });
    }
    return presentTurn(turn, input.hidden, workspace.baseCurrency);
  };
  const semanticAvailable = workspace.type === "personal" && deps.assistantToolPilot !== false && !!deps.gateway?.proposeAssistantTool;
  const quick = semanticAvailable ? null : chatQuickReply(input.text);
  if (quick !== null) {
    return show({ id: deps.entryId(), role: "assistant", text: quick, alert: null, cards: [], degraded: false, thinking: null, thoughtSeconds: 0 });
  }
  const handledReminder = await input.reminder?.(workspace, input.text);
  const reminder = handledReminder?.card;
  if (handledReminder?.text) {
    return show({ id: deps.entryId(), role: "assistant", text: handledReminder.text, cards: [], alert: null, degraded: false, thinking: null, thoughtSeconds: 0 });
  }
  if (handledReminder !== undefined && reminder !== undefined) {
    return show({
      id: deps.entryId(), role: "assistant", text: reminder?.needsFutureTime ? "当天的建议时间已过，请选择未来时间后保存。" : reminder?.suggestedTime ? "建议时间 09:00，可修改。请核对日期和事项后保存。" : reminder ? "请检查提醒时间和事项，再确认保存。" : workspace.type === "personal" ? "请核对提醒日期、时间和事项。已过的日期需要重新指定。" : "请告诉我提醒日期、时间和事项。",
      cards: reminder ? [reminder] : [], alert: null, degraded: false, thinking: null, thoughtSeconds: 0,
    });
  }
  let responseAt: number | undefined;
  const tool = await input.tool?.(started === undefined ? undefined : {
    requestId, responseDone() { responseAt = performance.now(); },
  });
  if (tool) {
    const rendered = await show({ id: deps.entryId(), role: "assistant", text: tool.text, cards: tool.card ? [tool.card] : [], financialReminder: tool.financialReminder, financeRead: tool.financeRead, postingReceipt: tool.postingReceipt,
      alert: null, degraded: false, thinking: null, thoughtSeconds: 0 });
    if (started !== undefined) {
      const end = performance.now();
      deps.logger.info("assistant_tool_turn_timing", requestId, "mobile.assistant", {
        send_message_ms: Math.round(end - started),
        ...(responseAt === undefined ? {} : { post_response_local_ms: Math.round(end - responseAt) }),
      });
    }
    return rendered;
  }
  const storedGear = await thinkGearOf(deps);
  const gear = storedGear === "mid" ? "medium" : storedGear;
  if (deps.gateway === null) {
    return show({
      id: deps.entryId(),
      role: "assistant",
      text: OFFLINE_AI_MESSAGE,
      alert: null,
      cards: [],
      degraded: true,
      thinking: null,
      thoughtSeconds: 0,
    });
  }
  const rules = deps.store.listRecurringRules(deps.actor, workspace.id);
  const today = financeDay(deps.now(), workspace.type);
  const query = calendarQuery(deps.store, deps.actor, workspace, input.calendar, today);
  if (!rules.ok) {
    return fail(requestId, rules.error.message);
  }
  if (!query.ok) {
    return fail(requestId, query.error.message);
  }
  const liveRates = cachedRatesFor(deps, workspace);
  refreshRatesInBackground(deps, workspace);
  const listed = deps.store.listCategories(deps.actor, workspace.id);
  const categoryNames = listed.ok ? Object.fromEntries(listed.value.map((category) => [category.id, category.name])) : undefined;
  const turned = await runAssistantTurn({
    requestId,
    gear,
    gateway: deps.gateway,
    logger: deps.logger,
    onDelta: input.onDelta,
    digest: {
      store: deps.store,
      actor: deps.actor,
      workspaceId: workspace.id,
      accrualPeriod: today.slice(0, 7),
      liveRates,
      categoryNames,
      rules: rules.value,
      calendar: query.value,
      history,
      userText: input.text,
    },
  });
  if (!turned.ok) {
    return show({
      id: deps.entryId(),
      role: "assistant",
      text: `${turned.error.message} 请求号 ${requestId}`,
      alert: null,
      cards: [],
      degraded: true,
      thinking: null,
      thoughtSeconds: 0,
    });
  }
  const originalCards = turned.value.draftCards;
  const modelCard = originalCards[0];
  const payment = originalCards.length <= 1 && !turned.value.crossWorkspaceAlert &&
    (!modelCard?.workspaceType || modelCard.workspaceType === workspace.type)
    ? explicitForeignPayment(input.text, deps.now()) : null;
  const conflict = Boolean(payment && modelCard && (
    (modelCard.direction && modelCard.direction !== "expense") ||
    (modelCard.currency && modelCard.currency !== payment.currency) ||
    (modelCard.amountMinor != null && modelCard.amountMinor !== payment.amountMinor) ||
    (modelCard.txDate && payment.txDate && modelCard.txDate !== payment.txDate)
  ));
  const local = payment && payment.txDate && (!modelCard || conflict);
  const candidates = local
    ? [{ title: modelCard?.title ?? "跨币种支出", amountMinor: null, workspaceType: null }]
    : conflict ? [] : originalCards;
  const cards = candidates.flatMap((card) => {
    if ((card.workspaceType && card.workspaceType !== workspace.type) ||
        (card.currency && card.currency !== workspace.baseCurrency && describesUnsettledPayment(input.text))) return [];
    const direction = card.direction ?? (payment ? "expense" : undefined);
    const txDate = card.txDate ?? payment?.txDate;
    const currency = SUPPORTED_CURRENCIES.find(code => code === (card.currency ?? payment?.currency));
    const amount = card.amountMinor ?? payment?.amountMinor ?? 0;
    if (!direction || !txDate || !validDraftDate(txDate) || !currency || amount <= 0 ||
        !draftMatchesStatement(input.text, txDate, direction, workspace, today)) return [];
    const hint = card.accountHint && input.text.replace(/\s+/g, "").includes(card.accountHint.replace(/\s+/g, "")) ? card.accountHint : undefined;
    const accounts = payment ? {
      paymentAccountId: foreignPaymentAccount(deps, workspace, payment.paymentCurrency, input.text),
      categoryAccountId: draftAccounts(deps, workspace, direction, workspace.baseCurrency).categoryAccountId,
    } : draftAccounts(deps, workspace, direction, currency, hint);
    const cardId = deps.entryId();
    input.suggestions.set(cardId, {
      description: card.title,
      txDate,
      currency,
      paymentCurrency: payment?.paymentCurrency,
      settledAmountMinor: payment?.stated,
      direction,
      accountRequired: true,
      workspaceId: workspace.id,
      ...accounts,
      amountMinor: amount,
      netMinor: amount,
      taxMinor: 0,
      grossMinor: amount,
      linkPersonalAdvance: false,
    });
    return [{ id: cardId, title: card.title, currency, direction, amountMinor: amount, workspaceType: card.workspaceType }];
  });
  const prior = deps.chat.getState().book(workspace.id).pendingCards;
  deps.chat.getState().setPendingCards(workspace.id, [
    ...prior,
    ...cards.map((card) => ({
      id: card.id,
      title: card.title,
      amountMinor: card.amountMinor,
      workspaceType: card.workspaceType,
    })),
  ]);
  return show({
    id: deps.entryId(),
    role: "assistant",
    text: conflict && cards.length > 0 ? "模型建议与原文不一致。已按原文生成草稿，请核对原价与账户；请填写实扣或明确采用参考估算。"
      : conflict || cards.length < candidates.length ? "部分内容无法确认方向、日期、账户或币种，请核对后手动记账。"
      : local ? "已按原文生成跨币种草稿，请核对原价、账户及结算金额。" : turned.value.say,
    alert: turned.value.crossWorkspaceAlert?.message ?? null,
    cards,
    degraded: false,
    thinking: turned.value.thinking.length > 0 ? turned.value.thinking : null,
    thoughtSeconds: turned.value.thoughtSeconds,
  });
}
