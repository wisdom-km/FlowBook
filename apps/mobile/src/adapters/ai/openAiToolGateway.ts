import { withinAssistantDeadline } from "./assistantDeadline";
import { bindPersonalPostingReview } from "./personalPostingReviewGateway";
import { localDay, normalizeAssistantJson, readAssistantDecision, supportsArkKimiLowReasoning,
  type AiGatewayPort, type AppLogger, type AssistantToolFrame, type ModelEndpoint } from "@flowbook/core";
import { readAssistantJsonSse } from "./assistantJsonSse";
import { createAssistantTiming, readAssistantResponseBody, writeAssistantTiming, type AssistantTimingStage } from "./assistantTiming";

type ToolRequest = Parameters<NonNullable<AiGatewayPort["proposeAssistantTool"]>>[0];
export type AssistantGatewayMode = "native" | "json";
export type AssistantReasoning = "low" | "off";
export interface AssistantProviderOptions {
  readonly reasoning?: AssistantReasoning;
  readonly jsonObject?: boolean;
  readonly diagnostics?: boolean;
  readonly onStreamPhase?: (stage: AssistantTimingStage) => void;
  readonly onStreamResult?: (result: ProviderResponse | null, outcome: RequestOutcome) => void;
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
const financeInstruction = "finance.read(queryKind,source,accountRef?,secondAccountRef?,accountTitle?,scope?,period?,month?,periodSource?,startDate?,endDate?,categoryTitle?,categoryScope?,subscriptionTitle?,currency?,continuation?,page?)。balances余额禁期间，bills收支退款，subscriptions订阅估算，account_identity币种。source完整原话，账户用完整编号如A1，追问欠款用最近信用编号查balances，全部scope=all，全部分类categoryScope=all。period=current_month/previous_month/next_month/current_year，range需起止日期。明确月份仅month=YYYY-MM及逐字periodSource。追问沿用recentFinanceQuery.queryKind并给continuation=previous，未变字段省略。pendingAccount补A查余额，合计用近期两个引用。";

const postingInstruction = "ledger.post 单笔已发生：source完整原话，direction=income/expense/repayment，directionSource动作、amountSource含单位、description用途逐字，amountMinor整数分，currency=CNY，accountRef收付A。信用消费expense禁creditRef。还款repayment必填accountRef付款方和creditRef信用方，均用本句不同编号如A1、A2，缺则澄清。commitment=explicit，settlement=occurred，scope=single。有日期含相对日期必给date=YYYY-MM-DD及逐字dateSource，否则省略。";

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
  { type: "function", function: { name: "finance_read", description: "读取当前个人账本的余额、收支或订阅。使用本机结果，不读取银行。",
    parameters: { type: "object", required: ["queryKind", "source"], additionalProperties: false,
      properties: { queryKind: { type: "string", enum: ["balances", "bills", "subscriptions", "account_identity"] }, source: { type: "string" },
        accountRef: { type: "string" }, secondAccountRef: { type: "string" }, accountTitle: { type: "string" }, scope: { const: "all" },
        period: { type: "string", enum: ["current_month", "previous_month", "next_month", "current_year", "range"] },
        month: { type: "string" }, periodSource: { type: "string" }, startDate: { type: "string" }, endDate: { type: "string" },
        categoryTitle: { type: "string" }, categoryScope: { const: "all" }, subscriptionTitle: { type: "string" }, currency: { type: "string" },
        continuation: { const: "previous" }, page: { type: "integer", minimum: 1, maximum: 9999 } } } } },
  { type: "function", function: { name: "ledger_change", description:"预览最近一笔还款的金额更正或撤销，须本人确认。",
    parameters:{type:"object",additionalProperties:false,required:["operation","target","source"],properties:{
      operation:{enum:["edit","void"]},target:{enum:["latest"]},source:{type:"string"}}} } },
  { type: "function", function: { name: "ledger_post", description: "单笔已发生且用户明确授权记录的人民币收支，软件有独立写入核验。",
    parameters: { type: "object", additionalProperties: false,
      required: ["source", "direction", "directionSource", "amountMinor", "amountSource", "currency", "accountRef", "description", "commitment", "settlement", "scope"],
      properties: { source: { type: "string" }, direction: { enum: ["income", "expense", "repayment"] }, creditRef: {type:"string"}, directionSource: { type: "string" },
        amountMinor: { type: "integer", minimum: 1 }, amountSource: { type: "string" }, currency: { const: "CNY" },
        accountRef: { type: "string" }, date: { type: "string" }, dateSource: { type: "string" }, description: { type: "string" },
        commitment: { enum: ["explicit", "uncertain"] }, settlement: { enum: ["occurred", "uncertain"] }, scope: { enum: ["single", "uncertain"] } } } } },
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
  const enabled = new Set(["account_lookup", "ledger_simulate", "reminder_list", "reminder_create", "finance_read", "ledger_post", "ledger_change"]);
  if (state === "active" || state === "fired") {
    enabled.add("reminder_copy").add("reminder_reschedule").add("reminder_cancel");
    if (state === "fired") enabled.add("reminder_snooze");
  }
  if (state === "cancelled") enabled.add("reminder_undo");
  return tools.filter(tool => enabled.has(tool.function.name));
}

function nativeInstruction(state: ToolRequest["recentReminderState"]) {
  const lines = [
    "最近还款纠错 ledger_change(operation=edit改金额/void撤销,target=latest,source=完整原话)，勿新增或模拟。",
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
    ...[...lines, financeInstruction, postingInstruction].map(line => line.replace(/\b(account|ledger|reminder|finance)\./g, "$1_"))].join("\n");
}

function jsonInstruction(state: ToolRequest["recentReminderState"], noRecentPosting = false) {
  const lines = [
    '最终意图扁平JSON。否定、假设、引述或保留不变用 {"action":"none"}。问答用 answer，不明clarify。逐字引文，?缺省略。',
    'account.lookup(reference,source) 已有引用；ledger.simulate(amountMinor,source,superseded?) 仅演练，整数分，引旧金额。',
    'reminder.list_day(source,offsetDays?)整天含换日追问；仅明示完整名称用reminder.list_item(source,targetTitle,offsetDays?)。source引日期。',
    'reminder.create(source,title,claim,commitment,timeSource?,offsetDays?,independentSource?)。source仅日期，口语相对日期必填offsetDays整数，timeSource含时段和钟点，title事项原文禁改写。claim逐字等于utterance含首尾和标点，明确explicit否则uncertain。',
  ];
  if (state === undefined) {
    lines.push('示例 {"action":"reminder.create","source":"隔天","offsetDays":1,"timeSource":"晚上七点","title":"浇水","claim":"隔天晚上七点喊我浇水","commitment":"explicit"}。');
  }
  if (state === "active" || state === "fired") {
    lines.push(
      '事项不同不能当成复制。独立新增须用independentSource逐字引动作与事项。复制保留原项与时刻。改期换时刻，取消移除。保留全名，日期和钟点单独引证。',
      '复制 {"action":"reminder.copy","source":"后天","targetTitle":"交水费","targetDateSource":"明天"}。source 仅新日期。未命名时用 targetSource 引用指代；无引文省略。明示原值才填 targetDateSource 或 targetTimeSource。',
      'reminder.reschedule(source,targetTitle 或 targetSource,targetDateSource?,targetTimeSource?) 中 source 是新钟点引文。reminder.cancel 使用同样字段，source 是取消要求。无引文省略目标。',
    );
    if (state === "fired") lines.push("reminder.snooze 同取消字段，仅已响提醒延后五分钟。");
  }
  if (state === "cancelled") lines.push("reminder.undo(source) 恢复刚取消的事项，source 引用恢复要求。");
  const clarification = '{"action":"clarify","reason":"amount"}限amount/account/intent/posting_change，外币非整分用amount。';
  lines.push(
    noRecentPosting ? "无可纠错的近期流水，更正或撤销仅clarify，禁新增。收支无账户默认scope=all。" :
    '按recentPostingDirection更正最近流水，普通收支改金额仅{"action":"entry.edit"}，撤销仅{"action":"entry.void"}。点名收支加direction=income/expense。非最近clarify。收支无账户默认scope=all。',
    '本地订阅subscription.add(source完整原话,title名称,accountRef本句A,cycle月monthly/年yearly,dateSource首扣日期)需人民币金额。停用subscription.cancel(source完整原话,title全名)。仅提醒用reminder.create。',
  );
  return [...lines, financeInstruction, postingInstruction + clarification + (noRecentPosting ? '' : ' 最近还款改金额仅{"action":"repayment.edit"}，撤销仅{"action":"repayment.void"}，禁另记或演练。')].join("\n");
}

type RequestOutcome = "parsed" | "http_failed" | "invalid_json" | "timeout" | "transport";

export interface ProviderResponse {
  readonly model?: unknown;
  readonly usage?: unknown;
  readonly choices?: readonly {
    readonly finish_reason?: unknown;
    readonly message?: { readonly content?: unknown; readonly tool_calls?: readonly unknown[] };
  }[];
}
const providerNames = new Map([["ledger_change","ledger.change"],["ledger_post", "ledger.post"], ["finance_read", "finance.read"], ["account_lookup", "account.lookup"], ["ledger_simulate", "ledger.simulate"], ["reminder_snooze", "reminder.snooze"], ["reminder_create", "reminder.create"], ["reminder_list", "reminder.list"], ["reminder_reschedule", "reminder.reschedule"],
  ["reminder_cancel", "reminder.cancel"], ["reminder_undo", "reminder.undo"], ["reminder_copy", "reminder.copy"]]);

function nativeAction(value: unknown): { readonly name: string; readonly args: string } | null {
  if (typeof value !== "object" || value === null || !("type" in value) || value.type !== "function" ||
      !("function" in value) || typeof value.function !== "object" || value.function === null) return null;
  const fn = value.function;
  if (!("name" in fn) || typeof fn.name !== "string" || !("arguments" in fn) || typeof fn.arguments !== "string") return null;
  const name = providerNames.get(fn.name);
  return name ? { name, args: fn.arguments } : null;
}

export function bindOpenAiToolGateway(endpoint: ModelEndpoint,
  post: (body: unknown, signal: AbortSignal, beforeFetch?: () => void) => Promise<Response>, allowed: (requestId: string) => boolean,
  timeoutMs: number, options?: AssistantProviderOptions, logger?: AppLogger) {
  const mode: AssistantGatewayMode = endpoint.assistantToolMode === "native" ? "native" : "json";
  const streaming = endpoint.assistantToolMode === "json-stream";
  const reasoning = options?.reasoning ??
    (endpoint.assistantToolReasoning === "low" && supportsArkKimiLowReasoning(endpoint) ? "low" : undefined);
  const kimiLow = reasoning === "low" && supportsArkKimiLowReasoning(endpoint);
  const jsonObject = options?.jsonObject ?? kimiLow;
  async function* proposeAssistantTool(request: ToolRequest): AsyncGenerator<AssistantToolFrame> {
    const timing = options?.diagnostics && logger ? createAssistantTiming() : undefined;
    if (!allowed(request.requestId)) { yield {type:"failure", reason:"rate_limit"}; return; }
    const mark = (stage: AssistantTimingStage) => {
      timing?.mark(stage);
      if (streaming) options?.onStreamPhase?.(stage);
    };
    const availableTools = toolScope(request.recentReminderState);
    const calendar = reminderCalendar(request.sentAt);
    const month = calendar ? new Date(calendar.today + "T12:00:00") : undefined;
    if (month) month.setDate(0);
    const body = {
      model: endpoint.model, stream: streaming, max_tokens: 2048,
      ...(reasoning === "low" ? { reasoning_effort: "low" } :
        reasoning === "off" ? { thinking: { type: "disabled" } } : {}),
      messages: [{ role: "system", content: mode === "native" ? nativeInstruction(request.recentReminderState) : jsonInstruction(request.recentReminderState, kimiLow && !request.recentPostingDirection) }, { role: "user", content: JSON.stringify({
        utterance: request.text, accountReferences: request.accountReferences, creditReferences: request.creditReferences,
        recentPostingDirection: request.recentPostingDirection, recentAccountReference: request.recentAccountReference, recentReminderReference: request.recentReminderReference,
        previousReminderList: request.previousReminderList, recentReminderState: request.recentReminderState, recentFinanceQuery: request.recentFinanceQuery,
        financeMonth: calendar?.today.slice(0, 7), previousFinanceMonth: month && localDay(month).slice(0, 7),
        sentAt: request.sentAt, timeZone: request.timeZone, calendar,
      }) }],
      ...(mode === "native" ? { tools: availableTools, tool_choice: "auto" } :
        jsonObject ? { response_format: { type: "json_object" } } : {}),
    };
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let parsed: ProviderResponse | null = null;
    let normalized: string | null | undefined;
    let outcome: RequestOutcome = "transport";
    let failure: "timeout" | "transport" | "rate_limit" | undefined;
    try {
      const response = await withinAssistantDeadline(controller.signal,
        post(body, controller.signal, timing || streaming ? () => mark("prepared") : undefined));
      mark("headers");
      if (!response.ok) {
        outcome = "http_failed";
        failure = response.status === 429 ? "rate_limit" : "transport";
      } else if (streaming) {
        parsed = await withinAssistantDeadline(controller.signal, readAssistantJsonSse(response, controller.signal, mark));
        mark("parsed");
        normalized = normalizeAssistantJson(parsed.choices?.[0]?.message?.content as string, {
          utterance: request.text, sentAt: request.sentAt, creditReferences: request.creditReferences, recentReminderReference: request.recentReminderReference,
          recentReminderState: request.recentReminderState,
        });
        if (!normalized || !readAssistantDecision({ transport: "json", finished: true, text: normalized })) {
          outcome = "invalid_json";
          return;
        }
        mark("parameters_complete");
      } else {
        parsed = timing ? JSON.parse((await withinAssistantDeadline(controller.signal, readAssistantResponseBody(response, timing.mark))) ?? "") as ProviderResponse | null
          : await withinAssistantDeadline(controller.signal, response.json()) as ProviderResponse | null;
        mark("parsed");
      }
      if (performance.now() - started >= timeoutMs) controller.abort();
      if (!failure) outcome = controller.signal.aborted ? "timeout" : "parsed";
      if (controller.signal.aborted) failure = "timeout";
    } catch (error) {
      outcome = controller.signal.aborted ? "timeout" : error instanceof SyntaxError ? "invalid_json" : "transport";
      if (outcome !== "invalid_json") failure = outcome;
      parsed = null;
    } finally {
      clearTimeout(timer);
      if (streaming) options?.onStreamResult?.(parsed, outcome);
      if (timing && logger) writeAssistantTiming(logger, request.requestId, timing.snapshot(), outcome);
    }
    if (failure) {
      yield { type: "failure", reason: failure };
      return;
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
      const content = streaming ? normalized : mode === "json" ? normalizeAssistantJson(choice.message.content, {
        utterance: request.text, sentAt: request.sentAt, creditReferences: request.creditReferences, recentReminderReference: request.recentReminderReference,
        recentReminderState: request.recentReminderState,
      }) : choice.message.content;
      if (typeof content !== "string") return;
      if (mode === "native") {
        const reply = readAssistantDecision({ transport: "json", finished: true, text: content });
        if (reply?.kind !== "answer" && reply?.kind !== "none" && reply?.kind !== "clarify") return;
      }
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: content };
    } else {
      return;
    }
    yield { type: "complete" };
  };
  return { proposeAssistantTool, verifyPersonalPosting: bindPersonalPostingReview(endpoint, post, allowed, reasoning === "low", logger, kimiLow && jsonObject) };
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
