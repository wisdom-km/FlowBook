import { personalPostingWireKeys } from "./personalPostingTool";
import { financeWireKeys } from "./financeTool";
import { expandCompactDayPart, localDay, parseReminderRequest } from "../../domain/localReminder";
import { readWireObject, stringToken, type WireObject } from "./assistantWire";

interface JsonRequestContext {
  readonly utterance: string;
  readonly sentAt?: string;
  readonly recentReminderReference?: string;
  readonly recentReminderState?: "active" | "fired" | "cancelled";
}

const passive = new Set(["none", "answer", "clarify"]);
const argumentsByAction = {
  "finance.read": financeWireKeys,
  "account.lookup": ["reference", "source"],
  "subscription.add": ["source","title","cycle","dateSource","accountRef"],
  "subscription.cancel": ["source","title"],
  "entry.change": ["source","operation","direction"],
  "ledger.change": ["operation","source","target"],
  "ledger.post": personalPostingWireKeys,
  "ledger.simulate": ["amountMinor", "source", "superseded"],
  "reminder.create": ["source", "timeSource", "title", "claim", "commitment", "independentSource"],
  "reminder.list_day": ["source", "offsetDays"],
  "reminder.list_item": ["source", "offsetDays", "targetTitle"],
  "reminder.undo": ["source"],
  "reminder.copy": ["source", "targetTitle", "targetSource", "targetDateSource", "targetTimeSource"],
  "reminder.reschedule": ["source", "targetTitle", "targetSource", "targetDateSource", "targetTimeSource"],
  "reminder.cancel": ["source", "targetTitle", "targetSource", "targetDateSource", "targetTimeSource"],
  "reminder.snooze": ["source", "targetTitle", "targetSource", "targetDateSource", "targetTimeSource"],
} as const;

function scheduleEvidence(quote: string, now: Date, clockOnly = false) {
  const marker = "核对时间";
  const parsed = parseReminderRequest(`提醒我${clockOnly ? "明天 " : ""}${expandCompactDayPart(quote)} ${marker}`, now, true);
  return parsed?.title === marker ? parsed : null;
}

function normalizeTarget(args: Map<string, string>, fields: WireObject, action: string, now: Date): boolean {
  const title = fields.get("targetTitle");
  const pointer = fields.get("targetSource");
  if (title !== undefined && pointer !== undefined) return false;
  const dateQuote = stringToken(fields.get("targetDateSource"));
  const clockQuote = stringToken(fields.get("targetTimeSource"));
  if (title === undefined && pointer === undefined) {
    return action !== "reminder.snooze";
  }

  args.set("targetKind", JSON.stringify(title === undefined ? "reference" : "explicit"));
  if (typeof title === "string") args.set("targetSource", title);
  if (action === "reminder.copy") return true;

  if (typeof dateQuote === "string") {
    const date = scheduleEvidence(dateQuote, now);
    if (!date) return false;
    args.set("targetDate", JSON.stringify(date.date));
  }
  if (typeof clockQuote === "string") {
    const clock = scheduleEvidence(clockQuote, now, true);
    if (!clock?.time || clock.suggestedTime) return false;
    args.set("targetTime", JSON.stringify(clock.time));
  }
  return true;
}

/** Decode a flat provider reply and pass only canonical, lexically validated arguments onward. */
export function normalizeAssistantJson(text: string, context: JsonRequestContext): string | null {
  const fields = readWireObject(text, true);
  if (!fields) return null;
  // The previous envelope is still recognized by the same strict downstream parser.
  if (!fields.has("action")) return text;
  const action = stringToken(fields.get("action"));
  if (typeof action !== "string") return null;
  if (action === "entry.edit" || action === "entry.void") {
    const direction = fields.size === 1 ? "latest" : stringToken(fields.get("direction"));
    if (fields.size > 2 || (direction !== "income" && direction !== "expense" && direction !== "latest")) return null;
    return JSON.stringify({name:"entry.change",arguments:{operation:action==="entry.edit"?"edit":"void",direction,source:context.utterance}});
  }
  if (action === "repayment.edit" || action === "repayment.void") {
    if (fields.size !== 1) return null;
    return JSON.stringify({name:"ledger.change",arguments:{operation:action==="repayment.edit"?"edit":"void",
      target:"latest",source:context.utterance}});
  }
  if (passive.has(action)) {
    if (fields.size === 1) return JSON.stringify({ kind: action });
    const reason = stringToken(fields.get("reason"));
    return action === "clarify" && fields.size === 2 && (reason === "intent" || reason === "account" || reason === "amount" || reason === "posting_change")
      ? JSON.stringify({ kind: action, reason }) : null;
  }
  if (!Object.hasOwn(argumentsByAction, action)) return null;
  const keys: readonly string[] = argumentsByAction[action as keyof typeof argumentsByAction];
  const args = new Map<string, string>();
  for (const [key, token] of fields) {
    if (key === "action") continue;
    if (!keys.includes(key) || typeof token !== "string" || (!token.startsWith('"') && key !== "offsetDays" && key !== "amountMinor" && key !== "page")) return null;
    args.set(key, token);
  }

  const source = stringToken(args.get("source"));
  if (typeof source !== "string" || !source.trim() || source.length > 2000 || !context.utterance.includes(source)) return null;
  const now = new Date(context.sentAt ?? "");
  let name = action;
  if (action === "reminder.list_day" || action === "reminder.list_item") {
    if (!Number.isFinite(now.getTime())) return null;
    const offset = args.get("offsetDays");
    const evidence = scheduleEvidence(source, now);
    if (!evidence && (offset === undefined || !/^(?:[1-9]|[12]\d|3[01])$/.test(offset))) return null;
    now.setDate(now.getDate() + Number(offset ?? "0"));
    const date = evidence?.date ?? localDay(now);
    args.set("date", JSON.stringify(date));
    args.set("querySource", JSON.stringify(context.utterance));
    args.set("scope", JSON.stringify(action === "reminder.list_item" ? "item" : "day"));
    name = "reminder.list";
  } else if (action === "reminder.create") {
    const clock = stringToken(args.get("timeSource"));
    if (args.has("timeSource") && (typeof clock !== "string" || !clock.trim() || !context.utterance.includes(clock))) return null;
    const evidence = scheduleEvidence(clock ? source + clock : source, now);
    if (!evidence || (clock && evidence.suggestedTime)) return null;
    args.set("date", JSON.stringify(evidence.date));
    if (!evidence.suggestedTime && evidence.time) args.set("time", JSON.stringify(evidence.time));
  } else if (action.startsWith("reminder.")) {
    const state = context.recentReminderState;
    const allowed = action === "reminder.undo" ? state === "cancelled" :
      action === "reminder.snooze" ? state === "fired" : state === "active" || state === "fired";
    if (context.recentReminderReference !== "R1" || !allowed) return null;
    args.set("reference", '"R1"');
    if (action !== "reminder.undo" && !normalizeTarget(args, fields, action, now)) return null;
    if ((action === "reminder.reschedule" || action === "reminder.cancel") && !args.has("targetSource")) {
      name += "_selection";
    }
    if (action === "reminder.reschedule") {
      const evidence = scheduleEvidence(source, now, true);
      if (!evidence?.time || evidence.suggestedTime) return null;
      args.set("time", JSON.stringify(evidence.time));
    }
  }
  const serialized = [...args].map(([key, token]) => `${JSON.stringify(key)}:${token}`).join(",");
  return `{"name":${JSON.stringify(name)},"arguments":{${serialized}}}`;
}
