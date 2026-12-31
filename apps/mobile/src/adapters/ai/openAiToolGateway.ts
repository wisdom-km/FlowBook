import { localDay, readAssistantDecision, type AiGatewayPort, type AssistantToolFrame } from "@flowbook/core";

type ToolRequest = Parameters<NonNullable<AiGatewayPort["proposeAssistantTool"]>>[0];
export type AssistantGatewayMode = "native" | "json";
export type AssistantReasoning = "low" | "off";
const reminderTargetProperties = {
  targetKind: { type: "string", enum: ["reference", "explicit"] }, targetSource: { type: "string" },
  targetTitle: { type: "string", description: "仅 explicit 提供。逐字引用事项本名；剥离范围日期和时刻，保留事项自身的修饰语。" },
  targetDate: { type: "string", description: "YYYY-MM-DD，原提醒日期，优先由 targetDateSource 提供证据。" },
  targetDateSource: { type: "string", description: "逐字引用原日期限定词，即使与事项相邻。须同时提供 targetDate。" },
  targetTime: { type: "string", description: "两类均可提供，HH:mm，须由 targetSource 支持的原时刻。" },
  targetTimeSource: { type: "string", description: "与 targetTime 配对的原时刻逐字片段，不能包含目的时刻。" },
};
const reminderTargetRequired = ["targetKind", "targetSource"];
const tools = [
  { type: "function", function: { name: "reminder_snooze", description: "用户要求已响事项稍后再响时，提议延后 5 分钟。用户要求其他间隔时澄清。",
    parameters: { type: "object", properties: { reference: { type: "string" }, source: { type: "string" }, ...reminderTargetProperties },
      required: ["reference", "source", ...reminderTargetRequired], additionalProperties: false } } },
  { type: "function", function: { name: "reminder_create", description: "为明确要求新增的个人事项提供本机提醒提案。",
    parameters: { type: "object", properties: { date: { type: "string" }, time: { type: "string" }, title: { type: "string" }, source: { type: "string" },
      claim: { type: "string" }, commitment: { type: "string", enum: ["explicit", "uncertain"] }, independentSource: { type: "string" } },
      required: ["date", "title", "source", "claim", "commitment"], additionalProperties: false } } },
  { type: "function", function: { name: "reminder_list", description: "按明确日期读取个人账本的本机提醒。",
    parameters: { type: "object", properties: { date: { type: "string" }, source: { type: "string" },
      offsetDays: { type: "integer", minimum: 0, maximum: 31, description: "相对日期距本机今天的日数。绝对日期省略。" } },
      required: ["date", "source"], additionalProperties: false } } },
  { type: "function", function: { name: "account_lookup", description: "读取当前个人账本中已有临时引用的单个账户。",
    parameters: { type: "object", properties: { reference: { type: "string" }, source: { type: "string" } },
      required: ["reference", "source"], additionalProperties: false } } },
  { type: "function", function: { name: "ledger_simulate", description: "预览明确请求的记账演练。不会生成真实流水。",
    parameters: { type: "object", properties: { amountMinor: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
      source: { type: "string" }, superseded: { type: "string" } }, required: ["amountMinor", "source"], additionalProperties: false } } },
  { type: "function", function: { name: "reminder_reschedule", description: "用户明确修改近期提醒时刻时提出改期。",
    parameters: { type: "object", properties: { reference: { type: "string" }, time: { type: "string" }, source: { type: "string" }, ...reminderTargetProperties },
      required: ["reference", "time", "source", ...reminderTargetRequired], additionalProperties: false } } },
  ...(["cancel", "undo"] as const).map(action => ({
    type: "function", function: { name: "reminder_" + action, description: action === "cancel" ? "取消当前会话明确选中的提醒。" : "撤销本会话的上次提醒取消。",
      parameters: { type: "object", properties: { reference: { type: "string" }, source: { type: "string" },
        ...(action === "cancel" ? reminderTargetProperties : {}) },
        required: ["reference", "source", ...(action === "cancel" ? reminderTargetRequired : [])], additionalProperties: false } },
  })),
  { type: "function", function: { name: "reminder_copy", description: "在用户明确指定的另一日期创建近期提醒的副本，保持原事项及时刻。",
    parameters: { type: "object", properties: { reference: { type: "string" }, date: { type: "string" }, source: { type: "string" }, ...reminderTargetProperties },
      required: ["reference", "date", "source", ...reminderTargetRequired], additionalProperties: false } } },
];
const sharedInstruction = [
  "理解完整话语的最终意图，包括否定、撤回、修正、假设及指代。只输出一次决策，不输出分析。",
  '无动作 {"kind":"none"}，普通问答 {"kind":"answer"}，证据不足 {"kind":"clarify","reason":"intent"}。reason 可为 amount、account 或 intent。',
  "source 和其他引文逐字取自 utterance。相对日直接取 calendar 的 ISO 值，无需换算时区。",
  "account.lookup(reference, source)：只取 accountReferences。ledger.simulate(amountMinor, source, superseded?)：仅记账演练，使用正整数分；更正时 source 引用最终金额，superseded 引用被替代金额。",
  "reminder.list(date, source, offsetDays?)：source 为日期原文，相对日期填距本机今天的天数，绝对日期省略偏移。",
  "reminder.create(date,title,source,claim,commitment,time?,independentSource?)：claim=完整 utterance，title=事项，source=日期时刻。只在明确新增单项时 commitment=explicit。已有上下文时独立新增必须引用指令片段 independentSource，事项与指令可位于不同分句。复制不可用新增，条件、疑问或撤回则澄清。",
  "变更通用必填字段：reference、source、targetKind、targetSource。reference 只可复制 recentReminderReference，它只是最近候选。你负责提取话语证据，应用负责匹配本机记录。不要猜对象或判断它是否在日历里。",
  '话语任意位置给出原事项名时用 explicit，只有未命名才用 reference。targetTitle 只逐字引用事项本名，保留事项自己的修饰语；相邻的原日期或时刻是定位条件，不属于标题。targetSource 引用原事项或指代，原日期和时刻分别引用 targetDateSource、targetTimeSource（对应 targetDate、targetTime）。',
  "reminder.reschedule 另填 time（新时刻），source 仅引用新时刻。reminder.copy 只需另填 date（新日期）；source 引用新日期。已有 active 引用时应用自行沿用原事项及时刻，不要询问或编造原值。原值、目的值顺序不限。",
  "reminder.cancel 和 reminder.snooze 只用变更通用字段，source 引用请求。稍后只指已响提醒延后 5 分钟；其他间隔澄清。reminder.undo 仅需 reference 与 source。",
  "日期 YYYY-MM-DD，时刻 HH:mm。确认没有明确最终动作时输出 none；无法划分目标或多个候选时澄清。",
].join("\n");

const nativeInstruction = [
  "需要执行工具时必须从 tools 中发出一次真实 tool_calls，不得把工具名和参数写进 message.content。无工具时才在 content 输出类别 JSON。",
  sharedInstruction.replace(/\b(account|ledger|reminder)\./g, "$1_"),
].join("\n");

const jsonInstruction = [
  '工具提案必须是含点分名称的 JSON 对象，例如 {"name":"reminder.cancel","arguments":{"reference":"R1","source":"取消刚才那条","targetKind":"reference","targetSource":"刚才那条"}}。不要使用 Markdown 或工具调用字段。',
  sharedInstruction,
].join("\n");

interface ProviderResponse {
  readonly choices?: readonly {
    readonly finish_reason?: unknown;
    readonly message?: { readonly content?: unknown; readonly tool_calls?: readonly unknown[] };
  }[];
}
const providerNames = new Map([["account_lookup", "account.lookup"], ["ledger_simulate", "ledger.simulate"], ["reminder_snooze", "reminder.snooze"], ["reminder_create", "reminder.create"], ["reminder_list", "reminder.list"], ["reminder_reschedule", "reminder.reschedule"],
  ["reminder_cancel", "reminder.cancel"], ["reminder_undo", "reminder.undo"], ["reminder_copy", "reminder.copy"]]);

function nativeAction(value: unknown): { readonly name: string; readonly args: string } | null {
  if (typeof value !== "object" || value === null || !("type" in value) || value.type !== "function" ||
      !("function" in value) || typeof value.function !== "object" || value.function === null) return null;
  const fn = value.function;
  if (!("name" in fn) || typeof fn.name !== "string" || !("arguments" in fn) || typeof fn.arguments !== "string") return null;
  const name = providerNames.get(fn.name);
  return name ? { name, args: fn.arguments } : null;
}

export function bindOpenAiToolGateway(mode: AssistantGatewayMode, model: string,
  post: (body: unknown, signal: AbortSignal) => Promise<Response>, allowed: (requestId: string) => boolean,
  timeoutMs: number, reasoning?: AssistantReasoning) {
  return async function* proposeAssistantTool(request: ToolRequest): AsyncGenerator<AssistantToolFrame> {
    if (!allowed(request.requestId)) return;
    const body = {
      model, stream: false, max_tokens: 2048,
      ...(reasoning === "low" ? { reasoning_effort: "low" } :
        reasoning === "off" ? { thinking: { type: "disabled" } } : {}),
      messages: [{ role: "system", content: mode === "native" ? nativeInstruction : jsonInstruction }, { role: "user", content: JSON.stringify({
        utterance: request.text, accountReferences: request.accountReferences,
        recentAccountReference: request.recentAccountReference, recentReminderReference: request.recentReminderReference,
        recentReminderState: request.recentReminderState,
        sentAt: request.sentAt, timeZone: request.timeZone, calendar: reminderCalendar(request.sentAt),
      }) }],
      ...(mode === "native" ? { tools, tool_choice: "auto" } : {}),
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let parsed: ProviderResponse | null;
    try {
      const response = await post(body, controller.signal);
      if (!response.ok) return;
      parsed = await response.json() as ProviderResponse | null;
      if (controller.signal.aborted) {
        yield { type: "failure", reason: "timeout" };
        return;
      }
    } catch (error) {
      if (controller.signal.aborted || !(error instanceof SyntaxError)) {
        yield { type: "failure", reason: controller.signal.aborted ? "timeout" : "transport" };
      }
      return;
    } finally {
      clearTimeout(timer);
    }
    if (!Array.isArray(parsed?.choices) || parsed.choices.length !== 1) return;
    const choice = parsed.choices[0];
    if (!choice?.message) return;
    const calls = choice.message.tool_calls;
    if (mode === "native" && choice.finish_reason === "tool_calls" && Array.isArray(calls) && calls.length === 1) {
      const call = nativeAction(calls[0]);
      if (!call) return;
      yield { type: "start", transport: "native", name: call.name };
      yield { type: "chunk", index: 0, text: call.args };
    } else if (choice.finish_reason === "stop" && (calls == null || (Array.isArray(calls) && calls.length === 0)) &&
        typeof choice.message.content === "string") {
      if (mode === "native") {
        const reply = readAssistantDecision({ transport: "json", finished: true, text: choice.message.content });
        if (reply?.kind !== "answer" && reply?.kind !== "none" && reply?.kind !== "clarify") return;
      }
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: choice.message.content };
    } else {
      return;
    }
    yield { type: "complete" };
  };
}

function reminderCalendar(sentAt?: string) {
  const day = new Date(sentAt ?? "");
  if (!Number.isFinite(day.valueOf())) return undefined;
  const today = localDay(day);
  day.setDate(day.getDate() + 1);
  const tomorrow = localDay(day);
  day.setDate(day.getDate() + 1);
  return { today, tomorrow, dayAfterTomorrow: localDay(day) };
}
