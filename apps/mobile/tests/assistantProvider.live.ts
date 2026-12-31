import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { normalizeAssistantJson, readAssistantDecision, supportsArkKimiLowReasoning } from "@flowbook/core";
import { createOpenAiGateway, type GatewayFetch } from "../src/adapters/ai/openAiGateway";
import { createAssistantTiming, readAssistantResponseBody, type AssistantTiming } from "../src/adapters/ai/assistantTiming";
import { safeReturnedAssistantModel } from "./assistantEvaluationTiming";
import type { ProviderResponse } from "../src/adapters/ai/openAiToolGateway";
import { boot, openEnv } from "./phase14ScanFixture";
import { formatDisplayMoney } from "../src/ui/tokens/moneyFormat";
import { evaluationActionMatchesCard, evaluationActions, type EvaluationAction } from "./assistantEvaluationAction";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

interface SyntheticCase {
  readonly id: string;
  readonly turns: readonly EvaluationTurn[];
}
const kinds = ["finance", "account", "simulation", "reminder", "none"] as const;
type Kind = typeof kinds[number];
interface EvaluationTurn {
  readonly text: string;
  readonly decision?: "confirm" | "cancel";
  readonly selectReminder?: true;
  readonly simulateAlarmFired?: true;
  readonly expected: {
    readonly kind: Kind;
    readonly financeIncludes?: readonly string[];
    readonly manualFinancialReminder?: boolean;
    readonly action?: EvaluationAction;
    readonly request?: "model" | "local";
    readonly reminderResult?: string;
    readonly amountMinor?: number;
    readonly status?: "pending" | "confirmed" | "cancelled" | "expired";
    readonly outcome?: string;
    readonly modelDecision?: string;
    readonly accountName?: string;
    readonly currency?: string;
    readonly reminder?: {
      readonly month: string;
      readonly count: number;
      readonly date?: string;
      readonly time?: string;
      readonly sameIdAsPrevious?: boolean;
      readonly schedules?: number;
      readonly revision?: number;
      readonly targetDate?: string;
      readonly titleIncludes?: readonly string[];
    };
  };
}

function validTurn(value: unknown): value is EvaluationTurn {
  if (typeof value !== "object" || value === null) return false;
  const turn = value as Partial<EvaluationTurn>;
  const expected = turn.expected;
  const reminder = expected?.reminder;
  return typeof turn.text === "string" && turn.text.trim().length > 0 && turn.text.length <= 1000 &&
    (turn.decision === undefined || turn.decision === "confirm" || turn.decision === "cancel") &&
    (turn.selectReminder === undefined || turn.selectReminder === true) &&
    (turn.simulateAlarmFired === undefined || turn.simulateAlarmFired === true) &&
    !!expected && kinds.includes(expected.kind) &&
    (expected.financeIncludes === undefined || (expected.kind === "finance" && Array.isArray(expected.financeIncludes) &&
      expected.financeIncludes.length > 0 && expected.financeIncludes.length <= 20 &&
      expected.financeIncludes.every(item => typeof item === "string" && item.trim().length > 0 && item.length <= 160))) &&
    (expected.manualFinancialReminder === undefined || typeof expected.manualFinancialReminder === "boolean") &&
    (expected.action === undefined || evaluationActions.includes(expected.action)) &&
    (expected.request === undefined || expected.request === "model" || expected.request === "local") &&
    (expected.reminderResult === undefined || (expected.kind === "reminder" && typeof expected.reminderResult === "string" && expected.reminderResult.length <= 2500)) &&
    (expected.amountMinor === undefined || (expected.kind === "simulation" && tokenCount(expected.amountMinor) !== undefined && expected.amountMinor > 0)) &&
    (expected.status === undefined || ["pending", "confirmed", "cancelled", "expired"].includes(expected.status)) &&
    (expected.outcome === undefined || /^[a-z_]{1,30}$/.test(expected.outcome)) &&
    (expected.modelDecision === undefined || /^[a-z_.]{1,30}$/.test(expected.modelDecision)) &&
    (expected.accountName === undefined || (typeof expected.accountName === "string" && expected.accountName.length <= 80)) &&
    (expected.currency === undefined || /^[A-Z]{3}$/.test(expected.currency)) &&
    (reminder === undefined || (!!reminder && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(reminder.month) &&
      Number.isSafeInteger(reminder.count) && reminder.count >= 0 &&
      (reminder.date === undefined || /^\d{4}-\d{2}-\d{2}$/.test(reminder.date)) &&
      (reminder.titleIncludes === undefined || (Array.isArray(reminder.titleIncludes) &&
        reminder.titleIncludes.length > 0 && reminder.titleIncludes.length <= 8 &&
        reminder.titleIncludes.every(part => typeof part === "string" && part.trim().length > 0 && part.length <= 40))) &&
      (reminder.targetDate === undefined || /^\d{4}-\d{2}-\d{2}$/.test(reminder.targetDate)) &&
      (reminder.time === undefined || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reminder.time)) &&
      (reminder.sameIdAsPrevious === undefined || typeof reminder.sameIdAsPrevious === "boolean") &&
      (reminder.schedules === undefined || tokenCount(reminder.schedules) !== undefined) &&
      (reminder.revision === undefined || tokenCount(reminder.revision) !== undefined)));
}
interface RequestMetrics {
  durationMs: number;
  timing?: AssistantTiming;
  returnedModel?: string;
  sentReasoningEffort?: "low";
  status: number | null;
  inputTokens?: number;
  outputTokens?: number;
  decision?: string;
  validatedDecision?: string;
  proposedAmountMinor?: number;
  proposedReminderTime?: string;
  proposedTargetDate?: string;
  hasTargetTimeSource?: boolean;
  failure?: "timeout" | "transport";
}

function safeCases(path: string): readonly SyntheticCase[] {
  const rows = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 120) throw new Error("invalid synthetic cases");
  const ids = new Set<string>();
  for (const row of rows) {
    if (typeof row?.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(row.id) || ids.has(row.id) ||
        !Array.isArray(row.turns) || !row.turns.length || row.turns.length > 10 || !row.turns.every(validTurn)) {
      throw new Error("invalid synthetic case");
    }
    ids.add(row.id);
  }
  return rows;
}

function tokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function decisionOf(choice: { finish_reason?: unknown; message?: { content?: unknown; tool_calls?: unknown } } | undefined) {
  if (choice?.finish_reason === "length") return "output_limit";
  if (choice?.finish_reason === "tool_calls" && Array.isArray(choice.message?.tool_calls)) {
    const name = choice.message.tool_calls[0]?.function?.name;
    return ["finance_read", "account_lookup", "ledger_simulate", "reminder_create", "reminder_list", "reminder_reschedule", "reminder_cancel", "reminder_undo", "reminder_copy", "reminder_snooze"].includes(name)
      ? name : "invalid";
  }
  if (choice?.finish_reason !== "stop" || typeof choice.message?.content !== "string") return "incomplete";
  try {
    const value = JSON.parse(choice.message.content);
    const kinds = ["answer", "clarify", "none", "finance.read", "account.lookup", "ledger.simulate", "reminder.create", "reminder.list", "reminder.reschedule", "reminder.cancel", "reminder.undo", "reminder.copy", "reminder.snooze"];
    const action = value.action ?? value.kind ?? value.name;
    if (action === "reminder.list_day" || action === "reminder.list_item") return "reminder.list";
    return kinds.find(kind => kind === action) ?? "invalid";
  } catch { return "invalid"; }
}

function validatedDecisionOf(mode: "native" | "json", choice: { finish_reason?: unknown; message?: { content?: unknown; tool_calls?: unknown } } | undefined,
  context: Parameters<typeof normalizeAssistantJson>[1]) {
  const calls = choice?.message?.tool_calls;
  const fn = Array.isArray(calls) && calls.length === 1 && calls[0]?.type === "function" ? calls[0].function : null;
  const name = fn?.name === "finance_read" ? "finance.read" : fn?.name === "ledger_simulate" ? "ledger.simulate" : fn?.name === "account_lookup" ? "account.lookup" :
    fn?.name === "reminder_create" ? "reminder.create" : fn?.name === "reminder_list" ? "reminder.list" :
      fn?.name === "reminder_reschedule" ? "reminder.reschedule" : fn?.name === "reminder_cancel" ? "reminder.cancel" :
      fn?.name === "reminder_undo" ? "reminder.undo" : fn?.name === "reminder_copy" ? "reminder.copy" : fn?.name === "reminder_snooze" ? "reminder.snooze" : null;
  const args = fn?.arguments as unknown;
  const raw = choice?.message?.content;
  const content = mode === "json" && typeof raw === "string" ? normalizeAssistantJson(raw, context) : raw;
  const decision = mode === "native" && name && typeof args === "string" && choice?.finish_reason === "tool_calls"
    ? readAssistantDecision({ transport: "native", finished: true, calls: [{ name, arguments: args }] })
    : typeof content === "string" && choice?.finish_reason === "stop" &&
      (calls == null || (Array.isArray(calls) && calls.length === 0))
      ? readAssistantDecision({ transport: "json", finished: true, text: content }) : null;
  if (mode === "native" && choice?.finish_reason === "stop" && decision?.kind !== "answer" &&
      decision?.kind !== "none" && decision?.kind !== "clarify") return null;
  return decision;
}

it("runs only an explicitly authorized synthetic provider evaluation", async () => {
  if (process.env.FLOWBOOK_LIVE_RUN !== "YES" || process.env.CI) throw new Error("live evaluation disabled");
  const { FLOWBOOK_LIVE_BASE_URL: baseUrl, FLOWBOOK_LIVE_MODEL: model, FLOWBOOK_LIVE_KEY: key,
    FLOWBOOK_LIVE_CASES: casesPath, FLOWBOOK_LIVE_REPORT: reportPath, FLOWBOOK_LIVE_MAX_REQUESTS: max,
    FLOWBOOK_LIVE_MODE: mode, FLOWBOOK_LIVE_REASONING: reasoning, FLOWBOOK_LIVE_JSON_OBJECT: jsonObject, FLOWBOOK_LIVE_STREAM: streamOption } = process.env;
  const limit = Number(max);
  const streaming = streamOption === "YES";
  if (!baseUrl || !model || !key || !safeReturnedAssistantModel(model, key) ||
      !casesPath || !reportPath || (mode !== "native" && mode !== "json") ||
      (reasoning !== undefined && (mode !== "json" || (reasoning !== "low" && reasoning !== "off"))) ||
      (streamOption !== undefined && (!streaming || mode !== "json")) ||
      (jsonObject !== undefined && (mode !== "json" || jsonObject !== "YES")) ||
      !Number.isInteger(limit) || limit < 1 || limit > 120) throw new Error("invalid live evaluation configuration");
  let base: URL;
  try { base = new URL(baseUrl); } catch { throw new Error("invalid configured endpoint"); }
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) throw new Error("invalid configured endpoint");
  const endpoint = base.href.replace(/\/+$/, "") + "/chat/completions";
  const cases = safeCases(casesPath);
  const assistantToolMode = streaming ? "json-stream" : mode;
  const configuredKimiLow = reasoning === "low" && supportsArkKimiLowReasoning({ baseUrl, model, assistantToolMode });
  if (cases.reduce((count, row) => count + row.turns.length, 0) > limit) throw new Error("case count exceeds requested budget");

  const requests: RequestMetrics[] = [];
  const outcomes: unknown[] = [];
  let turnStartedAt: number | undefined;
  let observeStream: ((data: ProviderResponse | null, outcome: string) => void) | undefined;
  let observePhase: ReturnType<typeof createAssistantTiming>["mark"] | undefined;
  function recordDecision(metric: RequestMetrics, data: ProviderResponse, sent: Parameters<typeof normalizeAssistantJson>[1]) {
    const usage = data.usage as { readonly prompt_tokens?: unknown; readonly completion_tokens?: unknown } | undefined;
    metric.returnedModel = safeReturnedAssistantModel(data.model, key);
    metric.inputTokens = tokenCount(usage?.prompt_tokens);
    metric.outputTokens = tokenCount(usage?.completion_tokens);
    metric.decision = decisionOf(data.choices?.[0]);
    const validated = validatedDecisionOf(mode, data.choices?.[0], sent);
    metric.validatedDecision = validated?.kind === "finance-read" ? "finance.read" : validated?.kind === "tool" ? validated.call.name :
      validated?.kind === "reminder" ? `reminder.${validated.action}` : validated?.kind === "reminder-list" ? "reminder.list" :
        validated?.kind === "reminder-create" ? "reminder.create" :
          validated?.kind === "reminder-copy-selection" ? "reminder.copy_selection" :
            validated?.kind === "reminder-edit-selection" ? `reminder.${validated.action}_selection` : validated?.kind ?? "invalid";
    metric.proposedAmountMinor = validated?.kind === "tool" && validated.call.name === "ledger.simulate"
      ? validated.call.arguments.amountMinor : undefined;
    metric.proposedReminderTime = validated?.kind === "reminder" && validated.action === "reschedule" ? validated.time : undefined;
    metric.proposedTargetDate = validated?.kind === "reminder" && validated.action !== "undo" ? validated.targetDate : undefined;
    metric.hasTargetTimeSource = validated?.kind === "reminder" && validated.action !== "undo" ? !!validated.targetTimeSource : undefined;
  }
  const fetchFn: GatewayFetch = async (url, init) => {
    if (url !== endpoint || requests.length >= limit) throw new Error("request refused by evaluation guard");
    const wire = JSON.parse(init.body);
    if (configuredKimiLow && (wire.stream !== true || wire.reasoning_effort !== "low" || wire.thinking !== undefined)) {
      throw new Error("Expected the Ark Kimi streamed low-reasoning request");
    }
    const timing = createAssistantTiming(undefined, turnStartedAt);
    const metric: RequestMetrics = { status: null, durationMs: 0, ...(wire.reasoning_effort === "low" ? { sentReasoningEffort: "low" } : {}) };
    requests.push(metric);
    const signal = AbortSignal.any([init.signal, AbortSignal.timeout(10_000)]);
    const requestInit = { ...init, signal, redirect: "error" as const };
    const started = performance.now();
    const finish = () => {
      metric.durationMs = Math.round(performance.now() - started);
      metric.timing = timing.snapshot();
    };
    let handedOff = false;
    timing.mark("prepared");
    try {
      const response = await fetch(endpoint, requestInit);
      timing.mark("headers");
      metric.status = response.status;
      if (!response.ok) {
        await response.body?.cancel();
        return new Response(null, { status: response.status });
      }
      if (streaming) {
        const sent = JSON.parse(wire.messages[1].content);
        observePhase = timing.mark;
        observeStream = (data, outcome) => {
          if (data) recordDecision(metric, data, sent);
          if (outcome === "timeout" || outcome === "transport") metric.failure = outcome;
          if (outcome === "invalid_json") metric.validatedDecision = "invalid";
          finish();
          observePhase = undefined;
          observeStream = undefined;
        };
        handedOff = true;
        return response;
      }
      const body = await readAssistantResponseBody(response, timing.mark, 256_000);
      if (body === null) return new Response(null, { status: 502 });
      const data = JSON.parse(body);
      timing.mark("parsed");
      recordDecision(metric, data, JSON.parse(wire.messages[1].content));
      return new Response(body, { status: response.status });
    } catch {
      metric.failure = signal.aborted ? "timeout" : "transport";
      throw new Error("live request failed");
    } finally {
      if (!handedOff) finish();
    }
  };
  const logger = { info() {}, warn() {}, error() {} };
  const config = { baseUrl: base.href, model, apiKey: key };
  const gateway = createOpenAiGateway({ logger, chat: { ...config, assistantToolMode, ...(configuredKimiLow ? { assistantToolReasoning: "low" } : {}) }, vision: config, fetchFn,
    timeoutMs: 10_000, assistantProvider: { reasoning: configuredKimiLow ? undefined : reasoning, jsonObject: jsonObject === "YES",
      onStreamPhase: stage => observePhase?.(stage), onStreamResult: (data, outcome) => observeStream?.(data, outcome) } });
  try {
    for (const row of cases) {
      let schedules = 0;
      let previousReminderId: string | undefined;
      const env = openEnv(gateway, { reminderAlarms: {
        async reconcile() { schedules++; return "exact"; },
        async exactSettings() {},
        async allowNotifications() {},
      } });
      boot(env.controller);
      for (const [turn, spec] of row.turns.entries()) {
        if (spec.simulateAlarmFired) {
          const db = openNodeSqlExecutor(join(env.dir, "ledger.db"));
          try {
            if (!previousReminderId || db.runSync("UPDATE local_reminders SET state='attempted' WHERE id=? AND state='planned'", previousReminderId).changes !== 1) {
              throw new Error("synthetic reminder to mark fired was unavailable");
            }
          } finally { db.closeSync(); }
        }
        const before = requests.length;
        const schedulesBefore = schedules;
        const firstLog = env.lines.length;
        turnStartedAt = performance.now();
        const reply = await env.controller.sendMessage(spec.text);
        const sendMessageMs = Math.round(performance.now() - turnStartedAt);
        turnStartedAt = undefined;
        const card = "cards" in reply && reply.cards.length === 1 ? reply.cards[0] : undefined;
        const finance = "financeRead" in reply ? reply.financeRead : undefined;
        const kind = finance ? "finance" : card?.toolKind ?? (card?.simulation ? "simulation" : card ? "legacy" : "none");
        const financeText = finance ? [finance.title, finance.source, ...finance.facts,
          ...finance.rows.flatMap(row => [row.label, ...row.parts])].join("\n") : "";
        const financeMatched = spec.expected.financeIncludes?.every(value => financeText.includes(value)) ?? true;
        const requiresSelection = !!card?.reminderCandidate;
        const manualFinancialReminder = "financialReminder" in reply && !!reply.financialReminder;
        const manualFallbackMatched = spec.expected.manualFinancialReminder === undefined ||
          spec.expected.manualFinancialReminder === manualFinancialReminder;
        const requestCount = requests.length - before;
        const metric = requestCount === 1 ? requests[before] : undefined;
        const postResponseLocalMs = metric?.timing ? Math.max(0, sendMessageMs - metric.timing.elapsedMs) : undefined;
        const actualAction = metric?.validatedDecision?.replace(/_selection$/, "");
        const actionMatched = spec.expected.action === undefined ||
          (actualAction === spec.expected.action && (!card || evaluationActionMatchesCard(spec.expected.action, actualAction, card)));
        const pressable = card && actionMatched && (!spec.expected.action || card.simulation === "pending");
        let buttonAction: "select" | "confirm" | "cancel" | undefined;
        if (pressable && requiresSelection && spec.selectReminder) {
          await env.controller.resolveAssistantReminder(card.id, "select");
          buttonAction = "select";
        }
        let status = card?.simulation;
        if (pressable && spec.decision) {
          status = card.toolKind === "reminder" ? await env.controller.resolveAssistantReminder(card.id, spec.decision)
            : env.controller.resolveAssistantSimulation(card.id, spec.decision);
          buttonAction = spec.decision;
        }
        const journal = env.controller.searchLedger("", "all");
        const journalEntries = journal.ok ? journal.days.reduce((count, day) => count + day.rows.length, 0) : null;
        const reason = env.lines.slice(firstLog).map(line => JSON.parse(line))
          .find(line => line.event === "assistant_tool_pilot")?.fields?.reason_code;
        const amountLabel = kind === "simulation" && /^(?:[0-9,]+\.\d{2}) CNY$/.test(card?.amountLabel ?? "") ? card?.amountLabel : undefined;
        const rendered = card ? env.controller.messages().flatMap(message => message.cards).find(row => row.id === card.id) : undefined;
        const accountResult = rendered?.toolResult?.split(" · ");
        const modelDecision = metric?.decision;
        const requestOutcome = requestCount === 0 ? "none" : requestCount !== 1 ? "extra_requests" :
          metric?.failure ?? (metric?.status !== 200 ? "http_failed" :
            !metric.validatedDecision || metric.validatedDecision === "invalid" ? "invalid_response" : "valid_response");
        const requestMatched = spec.expected.request === "model" ? requestOutcome === "valid_response" :
          spec.expected.request === "local" ? requestOutcome === "none" : requestOutcome === "none" || requestOutcome === "valid_response";
        const expectedReminder = spec.expected.reminder;
        const reminders = expectedReminder ? env.controller.localReminders(expectedReminder.month) : [];
        const choices = expectedReminder?.targetDate ? reminders.filter(item => item.date === expectedReminder.targetDate) : reminders;
        const selected = choices.length === 1 ? choices[0] : undefined;
        const sameId = !!selected && selected.id === previousReminderId;
        if (selected) previousReminderId = selected.id;
        const scheduleCalls = schedules - schedulesBefore;
        const reminderTitleMatched = expectedReminder?.titleIncludes === undefined ||
          expectedReminder.titleIncludes.every(part => selected?.title.includes(part));
        const reminderMatched = reminderTitleMatched && (!expectedReminder || (reminders.length === expectedReminder.count &&
          (expectedReminder.date === undefined || selected?.date === expectedReminder.date) &&
          (expectedReminder.time === undefined || selected?.time === expectedReminder.time) &&
          (expectedReminder.revision === undefined || selected?.revision === expectedReminder.revision) &&
          (expectedReminder.sameIdAsPrevious === undefined || sameId === expectedReminder.sameIdAsPrevious) &&
          (expectedReminder.schedules === undefined || scheduleCalls === expectedReminder.schedules)));
        const matched = requestMatched && financeMatched && reminderMatched && actionMatched && manualFallbackMatched && kind === spec.expected.kind && (spec.expected.status === undefined || status === spec.expected.status) &&
          (spec.expected.reminderResult === undefined || rendered?.toolResult === spec.expected.reminderResult) &&
          (spec.expected.outcome === undefined || reason === spec.expected.outcome) &&
          (spec.expected.modelDecision === undefined || modelDecision === spec.expected.modelDecision) &&
          (spec.expected.accountName === undefined || accountResult?.[0] === spec.expected.accountName) &&
          (spec.expected.currency === undefined || (kind === "simulation" ? amountLabel?.endsWith(" " + spec.expected.currency) : accountResult?.[1] === spec.expected.currency)) &&
          (spec.expected.amountMinor === undefined || amountLabel === formatDisplayMoney(spec.expected.amountMinor, "CNY", false)) &&
          (spec.decision === undefined || buttonAction === spec.decision) && (!spec.selectReminder || (requiresSelection && buttonAction !== undefined));
        outcomes.push({ id: row.id, turn: turn + 1, requestCount, requestOutcome, sendMessageMs, postResponseLocalMs,
          kind, financeMatched, status, requiresSelection, manualFinancialReminder, manualFallbackMatched, actualAction, actionMatched, buttonAction, modelDecision, validatedDecision: metric?.validatedDecision, amountLabel,
          simulatedAlarmFired: spec.simulateAlarmFired === true,
          ...(expectedReminder ? { reminder: { count: reminders.length, date: selected?.date, time: selected?.time,
            titleMatched: reminderTitleMatched, sameId, revision: selected?.revision, scheduleCalls, scheduler: "synthetic" } } : {}),
          matched, localOutcome: typeof reason === "string" && /^[a-z_]{1,30}$/.test(reason) ? reason : undefined, journalEntries });
        expect(journalEntries).toBe(0);
        expect(requests.length - before).toBeLessThanOrEqual(1);
      }
    }
    expect(outcomes.every(outcome => !!(outcome as { matched?: boolean }).matched), "synthetic case expectations did not match").toBe(true);
  } finally {
    writeFileSync(reportPath, JSON.stringify({ mode, streaming, model, reasoning: reasoning ?? "default", jsonObject: jsonObject === "YES",
      limit, actualRequests: requests.length, requests, outcomes }, null, 2), { flag: "wx" });
  }
});
