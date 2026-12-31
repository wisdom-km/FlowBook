import { localDay, readAssistantDecision, type AiGatewayPort, type AssistantToolFrame } from "@flowbook/core";

type ToolRequest = Parameters<NonNullable<AiGatewayPort["proposeAssistantTool"]>>[0];
export type AssistantGatewayMode = "native" | "json";
export type AssistantReasoning = "low" | "off";
export interface AssistantProviderOptions {
  readonly reasoning?: AssistantReasoning;
  readonly jsonObject?: boolean;
}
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
  { type: "function", function: { name: "reminder_create", description: "用户明确要求在某个日期或时刻通知一件独立事项。根据语义判断，不要求特定动词。",
    parameters: { type: "object", properties: {
      date: { type: "string", description: "新事项日期，口语相对日期映射到 calendar。" },
      time: { type: "string", description: "用户给出的时刻，HH:mm；没有钟点时省略。" },
      title: { type: "string", description: "逐字引用要通知的事项本名。" },
      source: { type: "string", description: "逐字引用日期和所给钟点，保留口语缩写。" },
      claim: { type: "string", description: "完整 utterance。" }, commitment: { type: "string", enum: ["explicit", "uncertain"] },
      independentSource: { type: "string", description: "只有已有近期事项且明确要求另建时，逐字引用独立新增指令。" } },
      required: ["date", "title", "source", "claim", "commitment"], additionalProperties: false } } },
  { type: "function", function: { name: "reminder_list", description: "按明确日期读取个人账本的本机提醒。",
    parameters: { type: "object", properties: { date: { type: "string" }, source: { type: "string" },
      scope: { type: "string", enum: ["day", "item"] }, querySource: { type: "string", description: "逐字引用完整话语，保留条件或撤回。" },
      offsetDays: { type: "integer", minimum: 0, maximum: 31, description: "相对日期距本机今天的日数。绝对日期省略。" },
      targetTitle: { type: "string", description: "用户要求查看某事项时，逐字引用完整事项名；查看整天省略。" } },
      required: ["date", "source", "scope", "querySource"], additionalProperties: false } } },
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
  { type: "function", function: { name: "reminder_copy", description: "同一事项在另一日再做一次，原记录及原时刻保留。有事项名用 targetTitle；纯指代才用 targetSource。",
    parameters: { type: "object", properties: {
      reference: { type: "string" },
      source: { type: "string", description: "新的日期原话，只引用目的日。" },
      targetTitle: { type: "string", description: "独立、完整的原事项名称，保留自身修饰语，日期与钟点另填。" },
      targetSource: { type: "string", description: "仅未提及事项名时提供，逐字引用指代。" },
      targetDateSource: { type: "string", description: "用户给出的原日期原话。" },
      targetTimeSource: { type: "string", description: "用户给出的原钟点原话，沿用原时刻时省略。" },
    }, required: ["reference", "source"], oneOf: [{ required: ["targetTitle"] }, { required: ["targetSource"] }], additionalProperties: false } } },
];
function toolScope(state: ToolRequest["recentReminderState"]) {
  const enabled = new Set(["account_lookup", "ledger_simulate", "reminder_list", "reminder_create"]);
  if (state === "active" || state === "fired") {
    enabled.add("reminder_copy").add("reminder_reschedule").add("reminder_cancel");
    if (state === "fired") enabled.add("reminder_snooze");
  }
  if (state === "cancelled") enabled.add("reminder_undo");
  return tools.filter(tool => enabled.has(tool.function.name));
}

function nativeInstruction(state: ToolRequest["recentReminderState"]) {
  const lines = [
    "只判断修正后的最终意图。你提取证据，应用匹配并执行。否定、撤回、假设、引述无动作。只输出一个决策。",
    '无动作 {"kind":"none"}；通用问答 {"kind":"answer"}；不确定 {"kind":"clarify","reason":"intent"}（可选 reason: amount/account/intent）。',
    "引文须逐字来自 utterance。日期 YYYY-MM-DD 直接取 calendar，时间 HH:mm。只使用给出的临时引用。",
    "account.lookup(reference,source) 取 accountReferences；ledger.simulate(amountMinor,source,superseded?) 仅演练，正整数分，superseded 引用被纠正金额。",
    "reminder.list(date,source,scope,querySource,offsetDays?,targetTitle?) 仅明确查看，不能替代拒绝的动作。source=日期引文，querySource=完整 utterance。整天选 day；具名选 item 并给完整 targetTitle。reminder.create(date,title,source,claim,commitment,time?,independentSource?) 仅明确新增，claim=完整话语，commitment=explicit；有近期事项时另引独立新增指令。",
  ];
  if (state === undefined) {
    lines.push("没有近期提醒时，用户指定一个将来日期并要求到时通知一件事项，按独立新增处理。日期口语按语义映射到 calendar；若有钟点，source 保留连在一起的日期时刻原话，title 只引用事项。");
  }
  if (state === "active" || state === "fired") {
    lines.push("复制=另一天再做同一事项，保留原记录与原时刻；有新日期和原时刻仍是复制。改期=替换原时刻；取消=删除已有事项。标题保留自身修饰语，原日期或时刻另引用。");
    lines.push("改期及取消必填 reference/source/targetKind/targetSource；有事项名时 explicit+targetTitle，否则 reference。改期另填 time，source 引用新时刻。原值可用配对的 targetDate/targetDateSource、targetTime/targetTimeSource。");
    lines.push("reminder.copy 与 JSON 使用同一字段：reference、source、targetTitle 或 targetSource。source=新日期；话语任何位置有原事项名就填完整 targetTitle，仅未命名才给纯指代引文 targetSource。原日期、原钟点另引，不用计算日期。");
    if (state === "fired") lines.push("reminder.snooze 使用取消的字段，只适用于已响提醒延后五分钟。");
  }
  if (state === "cancelled") lines.push("reminder.undo(reference,source) 恢复刚取消的事项，source 引用恢复指令。");
  return ["需要工具时必须发出一个真实 tool_calls。content 仅用于无工具类别 JSON。",
    ...lines.map(line => line.replace(/\b(account|ledger|reminder)\./g, "$1_"))].join("\n");
}

function jsonInstruction(state: ToolRequest["recentReminderState"]) {
  const lines = [
    '按整个 utterance 的最终意图，只输出一个 JSON。明确否定、撤回、假设、引述或要求保留不变时，不为该事项提议操作。无请求 {"kind":"none"}，问答 {"kind":"answer"}，不确定 {"kind":"clarify"}。',
    '工具格式 {"name":"点分工具名","arguments":{...}}。只抽取证据，应用核对对象。引文逐字取自 utterance，日期参考 calendar，时刻 HH:mm。省略未明说的可选项（?）。',
    "account.lookup(reference,source) 只用已给引用；ledger.simulate(amountMinor,source,superseded?) 仅演练，整数分，superseded 是被更正金额引文。",
    "reminder.list(date,source,scope,querySource,offsetDays?,targetTitle?) 仅用户要求查看；日期引文 source，完整话语 querySource。scope 为 day 或 item，item 须附事项全名。",
    "reminder.create(date,title,source,claim,commitment,time?,independentSource?) 只建独立事项。source 引用日期和钟点，title 引用事项，claim 为完整话语。明确才填 explicit，有近期项时另引独立新增指令。",
  ];
  if (state === undefined) {
    lines.push('新增示例 {"name":"reminder.create","arguments":{"date":"2031-06-16","time":"19:00","title":"浇水","source":"明晚七点","claim":"明晚七点叫我浇水","commitment":"explicit"}}。实际以用户的日期和原话为准。');
  }
  if (state === "active" || state === "fired") {
    lines.push(
      "复制是同一事项加在另一天，原项原时刻保留；事项不同不能当成复制。改期是替换时刻；取消是移除原项。提到哪个事项就引哪个全名，保留所有事项修饰语，日期和钟点分开。",
      '复制 {"name":"reminder.copy","arguments":{"reference":"R1","source":"后天","targetTitle":"交水费","targetDateSource":"明天"}}。source 仅目的日期引文；只指代时用 targetSource 代替 targetTitle。缺原对象引文则两者均省略，由用户选择。只在用户明示原日期或原钟点时附 targetDateSource 或 targetTimeSource；应用复算，不输出日期值。',
      '改期 reminder.reschedule(reference,time,source,targetKind,targetSource,targetTitle?)，source 引用新时间。取消 reminder.cancel(reference,source,targetKind,targetSource,targetTitle?)，source 引用取消要求。具名用 explicit 并附全名，未具名用 reference。原值有明示才附成对的 targetDate/targetDateSource 或 targetTime/targetTimeSource。',
    );
    if (state === "fired") lines.push("reminder.snooze 同取消字段，仅已响提醒延后五分钟。");
  }
  if (state === "cancelled") lines.push("reminder.undo(reference,source) 恢复刚取消的事项，source 引用恢复指令。");
  return lines.join("\n");
}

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
  timeoutMs: number, options?: AssistantProviderOptions) {
  return async function* proposeAssistantTool(request: ToolRequest): AsyncGenerator<AssistantToolFrame> {
    if (!allowed(request.requestId)) return;
    const availableTools = toolScope(request.recentReminderState);
    const body = {
      model, stream: false, max_tokens: 2048,
      ...(options?.reasoning === "low" ? { reasoning_effort: "low" } :
        options?.reasoning === "off" ? { thinking: { type: "disabled" } } : {}),
      messages: [{ role: "system", content: mode === "native" ? nativeInstruction(request.recentReminderState) : jsonInstruction(request.recentReminderState) }, { role: "user", content: JSON.stringify({
        utterance: request.text, accountReferences: request.accountReferences,
        recentAccountReference: request.recentAccountReference, recentReminderReference: request.recentReminderReference,
        recentReminderState: request.recentReminderState,
        sentAt: request.sentAt, timeZone: request.timeZone, calendar: reminderCalendar(request.sentAt),
      }) }],
      ...(mode === "native" ? { tools: availableTools, tool_choice: "auto" } :
        options?.jsonObject ? { response_format: { type: "json_object" } } : {}),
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
      if (!call || !availableTools.some(tool => providerNames.get(tool.function.name) === call.name)) return;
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
