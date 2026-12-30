import type { AiGatewayPort, AssistantToolFrame } from "@flowbook/core";

type ToolRequest = Parameters<NonNullable<AiGatewayPort["proposeAssistantTool"]>>[0];
export type AssistantGatewayMode = "native" | "json";
const reminderTargetProperties = {
  targetKind: { type: "string", enum: ["reference", "explicit"] }, targetSource: { type: "string" },
  targetTitle: { type: "string" }, targetDate: { type: "string" }, targetTime: { type: "string" },
};
const reminderTargetRequired = ["targetKind", "targetSource"];
const tools = [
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
  "允许使用账户读取、记账演练、提醒改期、复制、取消和撤销工具。只选真实意图，拒绝猜测引用、金额或捏造本机执行结果。",
  "account_lookup 仅可用本次 accountReferences 中的值。ledger_simulate 只用于明确请求的演练，人民币最小单位，须为正整数。",
  "提案的 source 必须逐字引用 utterance 中能支持最终动作、引用或金额的片段。不得改写。撤回输出 none，冲突或证据不足输出 clarify。",
  "用户明确更正一笔演练金额时，args.source 只引用最终金额片段，并在 args.superseded 逐字引用前一个被更正的金额片段。两笔独立金额不得当作更正。",
  '无需工具时只输出 {"kind":"answer"}、{"kind":"none"} 或 {"kind":"clarify","reason":"amount|account|intent"}，reason 取一个值。不加额外字段或 Markdown 围栏。',
  '结构化通道工具提案格式为 {"name":"account.lookup","arguments":{"reference":"A1","source":"逐字引用"}} 或 {"name":"ledger.simulate","arguments":{"amountMinor":100,"source":"逐字引用"}}。',
  '修改近期提醒的时刻只可使用 recentReminderReference。JSON 名称 reminder.reschedule，arguments 包含 reference、24 小时制 time 及逐字时间来源 source。无法判定对象、撤回或时间冲突时澄清。',
  '取消或撤销单条提醒的 JSON 名称为 reminder.cancel 或 reminder.undo，arguments 包含 reference 和完整逐字指令 source。只可引用 recentReminderReference。',
  '用户要求同一事项另一日也提醒时，JSON 名称 reminder.copy，arguments 为 {"reference":"R1","date":"YYYY-MM-DD","source":"逐字日期来源"}。reference 的值取 recentReminderReference。使用 sentAt 和 timeZone 理解相对日期。',
  "复制的 source 是原话中包含目标日期的片段，可以是完整分句。targetSource 独立标注原事项，targetTitle 逐字抄写完整事项名，去掉非名称的语法成分，保留名称内的修饰语，不可为匹配近期事项而缩短名称。",
  '改期、取消、复制还需 targetKind 和逐字 targetSource。用户给出事项或事件名时 targetKind 必须为 explicit，targetTitle 为逐字事项名，不能用近期指代替代明确事项。只在目标片段明确包含原日期或原时间时补充 targetDate 或 targetTime。纯指代、无事项名时才使用 reference。原时刻与目标时刻分开，撤回则输出 none。',
].join("\n");

interface ProviderResponse {
  readonly choices?: readonly {
    readonly finish_reason?: unknown;
    readonly message?: { readonly content?: unknown; readonly tool_calls?: readonly unknown[] };
  }[];
}
const providerNames = new Map([["account_lookup", "account.lookup"], ["ledger_simulate", "ledger.simulate"], ["reminder_reschedule", "reminder.reschedule"],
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
      model, stream: false, max_tokens: 1024,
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
