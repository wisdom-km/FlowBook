import type { AiGatewayPort, AssistantToolFrame } from "@flowbook/core";

type ToolRequest = Parameters<NonNullable<AiGatewayPort["proposeAssistantTool"]>>[0];
export type AssistantGatewayMode = "native" | "json";
const reminderTargetProperties = {
  targetKind: { type: "string", enum: ["reference", "explicit"] }, targetSource: { type: "string" },
  targetTitle: { type: "string", description: "仅 explicit 提供，逐字引用完整事项名。" },
  targetDate: { type: "string", description: "两类均可提供，YYYY-MM-DD，须由 targetSource 支持的原日期。" },
  targetTime: { type: "string", description: "两类均可提供，HH:mm，须由 targetSource 支持的原时刻。" },
};
const reminderTargetRequired = ["targetKind", "targetSource"];
const tools = [
  { type: "function", function: { name: "reminder_create", description: "为明确要求新增的个人事项提供本机提醒提案。",
    parameters: { type: "object", properties: { date: { type: "string" }, time: { type: "string" }, title: { type: "string" }, source: { type: "string" } },
      required: ["date", "title", "source"], additionalProperties: false } } },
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
const instruction = [
  "你是流记的个人助手。逐句理解用户完整话语，包括否定、撤回、修正和指代。不得根据词语出现就调用工具。",
  "允许使用账户读取、记账演练、提醒新增、查询、改期、复制、取消和撤销工具。只选真实意图，拒绝猜测引用、金额或捏造本机执行结果。",
  "account_lookup 仅可用本次 accountReferences 中的值。ledger_simulate 只用于明确请求的演练，人民币最小单位，须为正整数。",
  "提案的 source 必须逐字引用 utterance 中能支持最终动作、引用或金额的片段。不得改写。撤回输出 none，冲突或证据不足输出 clarify。",
  "用户明确更正一笔演练金额时，args.source 只引用最终金额片段，并在 args.superseded 逐字引用前一个被更正的金额片段。两笔独立金额不得当作更正。",
  '无需工具时只输出 {"kind":"answer"}、{"kind":"none"} 或 {"kind":"clarify","reason":"amount|account|intent"}，reason 取一个值。不加额外字段或 Markdown 围栏。',
  '结构化通道工具提案格式为 {"name":"account.lookup","arguments":{"reference":"A1","source":"逐字引用"}} 或 {"name":"ledger.simulate","arguments":{"amountMinor":100,"source":"逐字引用"}}。',
  '提醒提案的 reference 只取 recentReminderReference，使用 sentAt 和 timeZone 理解相对日期。以下 JSON 示例均需用实际原话替换引用片段。',
  '查询某日提醒的 JSON 格式 {"name":"reminder.list","arguments":{"date":"YYYY-MM-DD","source":"明天","offsetDays":1}}。source 逐字引用日期本身。相对日期提供 offsetDays（本机今天为 0），绝对日期省略。不明确日期则澄清。',
  '新增 JSON 示例 {"name":"reminder.create","arguments":{"date":"YYYY-MM-DD","time":"08:00","title":"核对款项","source":"明天早上八点"}}。source 仅逐字引用日期和时刻，title 逐字引用完整事项。未给时刻则省略 time，不可猜测。',
  '改期 JSON 示例 {"name":"reminder.reschedule","arguments":{"reference":"R1","time":"10:00","source":"上午十点","targetKind":"reference","targetSource":"早上九点","targetTime":"09:00"}}。',
  '取消 JSON 示例 {"name":"reminder.cancel","arguments":{"reference":"R1","source":"取消刚才那条","targetKind":"reference","targetSource":"刚才那条"}}。',
  '撤销最近一次取消 JSON 示例 {"name":"reminder.undo","arguments":{"reference":"R1","source":"恢复刚取消的提醒"}}，不加 target 字段。',
  '复制 JSON 示例 {"name":"reminder.copy","arguments":{"reference":"R1","date":"YYYY-MM-DD","source":"后天","targetKind":"explicit","targetSource":"核对款项这事","targetTitle":"核对款项"}}。',
  "改期的 source 只引用新时刻。复制的 source 须包含新日期。即使用户先说目的值，再说原值，也应分别提供各自的原话证据。",
  "复制的 source 是原话中包含目标日期的片段，可以是完整分句。targetSource 独立标注原事项，targetTitle 逐字抄写完整事项名，去掉非名称的语法成分，保留名称内的修饰语，不可为匹配近期事项而缩短名称。",
  '改期、取消、复制还需 targetKind 和逐字 targetSource。用户给出事项或事件名时 targetKind 必须为 explicit 并提供 targetTitle，不能用近期指代替代明确事项。无事项名时才使用 reference，省略 targetTitle。两类均可补充原日期 targetDate 和原时刻 targetTime，targetSource 必须包含对应原话，且不包含新的日期或时刻。撤回则输出 none。',
].join("\n");

interface ProviderResponse {
  readonly choices?: readonly {
    readonly finish_reason?: unknown;
    readonly message?: { readonly content?: unknown; readonly tool_calls?: readonly unknown[] };
  }[];
}
const providerNames = new Map([["account_lookup", "account.lookup"], ["ledger_simulate", "ledger.simulate"], ["reminder_create", "reminder.create"], ["reminder_list", "reminder.list"], ["reminder_reschedule", "reminder.reschedule"],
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
  post: (body: unknown) => Promise<Response>, allowed: (requestId: string) => boolean) {
  return async function* proposeAssistantTool(request: ToolRequest): AsyncGenerator<AssistantToolFrame> {
    if (!allowed(request.requestId)) return;
    const response = await post({
      model, stream: false, max_tokens: 2048,
      messages: [{ role: "system", content: instruction }, { role: "user", content: JSON.stringify({
        utterance: request.text, accountReferences: request.accountReferences,
        recentAccountReference: request.recentAccountReference, recentReminderReference: request.recentReminderReference,
        sentAt: request.sentAt, timeZone: request.timeZone,
      }) }],
      ...(mode === "native" ? { tools, tool_choice: "auto" } : {}),
    });
    if (!response.ok) return;
    const parsed = await response.json() as ProviderResponse | null;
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
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: choice.message.content };
    } else {
      return;
    }
    yield { type: "complete" };
  };
}
