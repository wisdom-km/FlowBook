import type { LedgerStore } from "../ports/ledgerStore";
import { calculateAssets, calculateHistoricalActivity } from "../useCases/calculateAssets";
import { buildMonthBoard, type CalendarQuery } from "../../domain/calendarBoard";
import type { CnyPerUnitE6 } from "../../domain/currency";
import type { ActorContext } from "../../domain/ledgerTypes";
import { addMinor, formatMinor, type CurrencyCode } from "../../domain/money";
import { annualProjectedMinor, monthlyEquivalentMinor, type RecurringRule } from "../../domain/recurring";
import { ok, type DomainError, type Result } from "../../domain/result";

export interface HistoryTurn {
  readonly role: "user" | "assistant";
  readonly text: string;
}

export interface ShortCodeMap {
  readonly accountCodeById: Readonly<Record<string, string>>;
  readonly entryCodeById: Readonly<Record<string, string>>;
  readonly ruleCodeById: Readonly<Record<string, string>>;
  readonly idByCode: Readonly<Record<string, string>>;
}

export interface LedgerDigestFacts {
  readonly baseCurrency: CurrencyCode;
  readonly netWorthMinor: number;
  readonly liquidMinor: number;
  readonly valuationMinor: number;
  readonly receivableMinor: number;
  readonly liabilityMinor: number;
  readonly expenseMinor: number;
  readonly incomeMinor: number;
  readonly netExpenseMinor: number;
  readonly subscriptionMonthlyMinor: number;
  readonly annualSubscriptionMinor: number;
  readonly calendarItemCount: number;
}

export interface AssistantMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

export interface DigestPacket {
  readonly facts: LedgerDigestFacts;
  readonly codes: ShortCodeMap;
  readonly messages: readonly AssistantMessage[];
}

export interface DigestInput {
  readonly store: LedgerStore;
  readonly actor: ActorContext;
  readonly workspaceId: string;
  readonly accrualPeriod?: string;
  readonly liveRates?: CnyPerUnitE6;
  readonly rules: readonly RecurringRule[];
  readonly calendar: CalendarQuery;
  readonly history: readonly HistoryTurn[];
  readonly userText: string;
}

export const ASSISTANT_SYSTEM = [
  "你是这个软件里的对话助手。你只根据本段规则，和这一轮 user 消息回答。",
  "",
  "规则：",
  "- 数字、分类、时间分组以 user 里预计算的账本摘要为准。不要自己重算，也不要另写一套口径。",
  "- 不知道就说不知道。不要编 user 消息里没有的记录。",
  "- 用读者正在用的语言。需要强调的核心结论、名称或关键数字用 **加粗**，不整段全加粗。",
  "- 按内容自选排版：一两句用段落；并列项用逐行无序列表；步骤用有序列表；需要提醒时用一行提示。不要把所有内容做成卡片。",
  "- 普通问答、查账和寒暄直接输出自然中文，可以 **加粗**、列表，需要时加一行提示。",
  "- 只有用户明确要求记一笔，并且要出确认草稿卡时，才输出单个 JSON 对象，不要加代码围栏：{\"say\":\"...\",\"draftCards\":[{\"title\":\"...\",\"amountMinor\":3800,\"workspaceType\":null}],\"suggestedWorkspaceType\":null}。",
  "- 不要输出思维过程。",
  "- 短编号只使用 user 给出的映射。不要发明账户、分录或规则编号。",
  "- 账目像是另一个账本时，只在 suggestedWorkspaceType 给出建议，不要静默切换账本。",
  "",
  "示例一（短）：",
  "用户：在吗",
  "助手：在。直接说你要查的事。",
  "",
  "示例二（并列）：",
  "用户：这一屏上有哪些待处理？",
  "助手：这一屏有两项待处理。",
  "- 甲，状态是未开始",
  "- 乙，状态是进行中",
  "",
  "示例三（提醒）：",
  "用户：可以清空吗？",
  "助手：提示：清空要你在界面上再确认一次。我不能从这里直接改数据。",
].join("\n");

const FAILURE_PLACEHOLDERS = new Set(["生成失败", "请求失败", "回复失败", "（失败）", "[failed]"]);

function assign(prefix: "A" | "E" | "S", ids: readonly string[], idByCode: Record<string, string>): Record<string, string> {
  const codeById: Record<string, string> = {};
  let next = 1;
  for (const id of ids) {
    if (codeById[id] !== undefined) {
      continue;
    }
    const code = `${prefix}${next}`;
    next += 1;
    codeById[id] = code;
    idByCode[code] = id;
  }
  return codeById;
}

export function buildShortCodeMap(input: {
  readonly accountIds: readonly string[];
  readonly entryIds: readonly string[];
  readonly ruleIds: readonly string[];
}): ShortCodeMap {
  const idByCode: Record<string, string> = {};
  return {
    accountCodeById: assign("A", input.accountIds, idByCode),
    entryCodeById: assign("E", input.entryIds, idByCode),
    ruleCodeById: assign("S", input.ruleIds, idByCode),
    idByCode,
  };
}

function placeholder(text: string): boolean {
  const normalized = text.trim().replace(/[。！!？?，,、.]+$/u, "").toLowerCase();
  return FAILURE_PLACEHOLDERS.has(normalized);
}

function unclosedJson(text: string): boolean {
  if (!text.startsWith("{") && !text.startsWith("[")) {
    return false;
  }
  try {
    JSON.parse(text);
    return false;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return true;
    }
    throw error;
  }
}

export function sanitizeHistory(turns: readonly HistoryTurn[]): HistoryTurn[] {
  const kept: HistoryTurn[] = [];
  for (const turn of turns) {
    const text = turn.text.trim();
    if (text.length === 0 || placeholder(text) || unclosedJson(text)) {
      continue;
    }
    kept.push({ role: turn.role, text });
  }
  return kept;
}

function xmlEscape(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function buildAssistantMessages(parts: {
  readonly digest: string;
  readonly shortMap: string;
  readonly history: string;
  readonly userText: string;
}): readonly AssistantMessage[] {
  const user = [
    "<ledger_digest>",
    xmlEscape(parts.digest),
    "</ledger_digest>",
    "<short_id_map>",
    xmlEscape(parts.shortMap),
    "</short_id_map>",
    "<clean_history>",
    xmlEscape(parts.history),
    "</clean_history>",
    "<user_message>",
    xmlEscape(parts.userText),
    "</user_message>",
  ].join("\n");
  return [
    { role: "system", content: ASSISTANT_SYSTEM },
    { role: "user", content: user },
  ];
}

function sumSubscriptions(
  rules: readonly RecurringRule[],
  base: CurrencyCode,
  table?: CnyPerUnitE6,
): Result<{ readonly monthly: number; readonly annual: number }, DomainError> {
  let monthly = 0;
  let annual = 0;
  for (const rule of rules) {
    if (rule.ruleKind !== "subscription" || rule.status !== "active") {
      continue;
    }
    const month = monthlyEquivalentMinor(rule, base, undefined, table);
    const year = annualProjectedMinor(rule, base, undefined, table);
    if (!month.ok) {
      return month;
    }
    if (!year.ok) {
      return year;
    }
    monthly = addMinor(monthly, month.value);
    annual = addMinor(annual, year.value);
  }
  return ok({ monthly, annual });
}

function renderFacts(facts: LedgerDigestFacts): string {
  const money = (name: string, minor: number): string => `${name}=${formatMinor(minor, facts.baseCurrency)}`;
  return [
    `base_currency=${facts.baseCurrency}`,
    money("net_worth", facts.netWorthMinor),
    money("liquid", facts.liquidMinor),
    money("valuation", facts.valuationMinor),
    money("receivable", facts.receivableMinor),
    money("liability", facts.liabilityMinor),
    money("expense", facts.expenseMinor),
    money("income", facts.incomeMinor),
    money("net_expense", facts.netExpenseMinor),
    money("subscription_monthly", facts.subscriptionMonthlyMinor),
    money("annual_subscription", facts.annualSubscriptionMinor),
    `calendar_item_count=${facts.calendarItemCount}`,
  ].join("\n");
}

function renderCodes(codes: ShortCodeMap): string {
  return Object.entries(codes.idByCode)
    .map(([code, id]) => `${code}=${id}`)
    .join("\n");
}

function renderHistory(turns: readonly HistoryTurn[]): string {
  return turns.map((turn) => `${turn.role}: ${turn.text}`).join("\n");
}

export function buildLedgerDigest(input: DigestInput): Result<DigestPacket, DomainError> {
  const workspace = input.store.getWorkspace(input.actor, input.workspaceId);
  if (!workspace.ok) {
    return workspace;
  }
  const assets = calculateAssets(input.store, input.actor, input.workspaceId, input.liveRates);
  if (!assets.ok) {
    return assets;
  }
  const activity = calculateHistoricalActivity(input.store, input.actor, input.workspaceId, input.accrualPeriod);
  if (!activity.ok) {
    return activity;
  }
  const entries = input.store.listEntries(input.actor, input.workspaceId);
  if (!entries.ok) {
    return entries;
  }
  const board = buildMonthBoard({ ...input.calendar, workspaceId: input.workspaceId });
  if (!board.ok) {
    return board;
  }
  const workspaceRules = input.rules.filter((rule) => rule.workspaceId === input.workspaceId);
  const subscriptions = sumSubscriptions(workspaceRules, workspace.value.baseCurrency, input.liveRates);
  if (!subscriptions.ok) {
    return subscriptions;
  }
  let calendarItemCount = 0;
  for (const cell of Object.values(board.value.cells)) {
    calendarItemCount += cell.items.length;
  }
  const facts: LedgerDigestFacts = {
    baseCurrency: workspace.value.baseCurrency,
    netWorthMinor: assets.value.netWorthMinor,
    liquidMinor: assets.value.liquidMinor,
    valuationMinor: assets.value.valuationMinor,
    receivableMinor: assets.value.receivableMinor,
    liabilityMinor: assets.value.liabilityMinor,
    expenseMinor: activity.value.expenseMinor,
    incomeMinor: activity.value.incomeMinor,
    netExpenseMinor: activity.value.netExpenseMinor,
    subscriptionMonthlyMinor: subscriptions.value.monthly,
    annualSubscriptionMinor: subscriptions.value.annual,
    calendarItemCount,
  };
  const codes = buildShortCodeMap({
    accountIds: assets.value.accounts.map((account) => account.accountId),
    entryIds: entries.value.map((entry) => entry.id),
    ruleIds: workspaceRules.map((rule) => rule.id),
  });
  const history = sanitizeHistory(input.history);
  const messages = buildAssistantMessages({
    digest: renderFacts(facts),
    shortMap: renderCodes(codes),
    history: renderHistory(history),
    userText: input.userText,
  });
  return ok({ facts, codes, messages });
}
