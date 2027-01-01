import { personalPostingWireKeys } from "./personalPostingTool";
import { financeWireKeys } from "./financeTool";
import { expandCompactDayPart, localDay, parseReminderRequest } from "../../domain/localReminder";
import { readWireObject, stringToken, type WireObject } from "./assistantWire";

interface JsonRequestContext {
  readonly utterance: string;
  readonly creditReferences?: readonly string[];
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
  "reminder.create": ["source", "timeSource", "offsetDays", "title", "claim", "commitment", "independentSource"],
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
  if (action === "entry.edit" || action === "entry.void" || action === "repayment.edit" || action === "repayment.void") {
    const repayment = action === "repayment.edit" || action === "repayment.void";
    const operation = action === "entry.edit" || action === "repayment.edit" ? "edit" : "void";
    const direction = fields.has("direction") ? stringToken(fields.get("direction")) : "latest";
    const amount = fields.get("amountMinor");
    if ((repayment && fields.has("direction")) ||
        Array.from(fields.keys()).some(key=>!["action","direction","amountMinor"].includes(key)) ||
        (direction !== "income" && direction !== "expense" && direction !== "latest")) return null;
    const amountMinor = Number(amount);
    if (amount !== undefined && (operation !== "edit" || !Number.isSafeInteger(amountMinor) ||
        amountMinor <= 0 || String(amountMinor) !== amount)) return null;
    return JSON.stringify({name:repayment ? "ledger.change" : "entry.change",arguments:{
      operation,...(repayment ? {target:"latest"} : {direction}),source:context.utterance,
      ...(amount === undefined ? {} : {amountMinor})}});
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

  const quoted = stringToken(args.get("source"));
  if (typeof quoted !== "string" || !quoted.trim() || quoted.length > 2000) return null;
  let source = quoted;
  if (!context.utterance.includes(source)) {
    // A normalized day alone cannot authorize a write. Require a literal, standalone
    // date + clock that independently resolves and agrees with the proposed day.
    const literal = stringToken(args.get("timeSource"));
    if (action !== "reminder.create" || typeof literal !== "string" || !literal.trim() ||
        !context.utterance.includes(literal) || !expandCompactDayPart(literal).startsWith(source)) return null;
    const sent = new Date(context.sentAt ?? "");
    const day = scheduleEvidence(source,sent);
    const full = scheduleEvidence(literal,sent);
    if (!day?.suggestedTime || !full || full.suggestedTime || day.date !== full.date) return null;
    source = literal;
    args.set("source", JSON.stringify(literal));
  }
  // A credit purchase has one account. A repeated identifier must denote that exact
  // credit account in this request. Never infer a missing repayment endpoint.
  if (action === "ledger.post" && stringToken(args.get("direction")) === "expense" && args.has("creditRef")) {
    const ref = stringToken(args.get("accountRef"));
    if (typeof ref !== "string" || ref !== stringToken(args.get("creditRef")) ||
        !context.creditReferences?.includes(ref)) return null;
    args.delete("creditRef");
  }
  // Repayment captions are always generated from the two verified local accounts.
  if (action === "ledger.post" && stringToken(args.get("direction")) === "repayment" && !args.has("description")) {
    const verb = args.get("directionSource");
    if (!verb) return null;
    args.set("description", verb);
  }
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
    const rawClock = stringToken(args.get("timeSource"));
    let clock = typeof rawClock === "string" ? rawClock : undefined;
    if (args.has("timeSource") && (!clock?.trim() || !context.utterance.includes(clock))) return null;
    if (clock && args.has("offsetDays") && clock.startsWith(source) && !scheduleEvidence(clock,now)) {
      const remainder = clock.slice(source.length).trim();
      const separate = scheduleEvidence(remainder, now, true);
      if (!separate || separate.suggestedTime || !separate.time) return null;
      clock = remainder;
      args.set("timeSource", JSON.stringify(clock));
    }
    const fullClock = clock && clock.startsWith(source) ? clock : undefined;
    const overlap = !!clock && source.includes(clock);
    if (fullClock) {
      const combined = scheduleEvidence(fullClock, now);
      const day = scheduleEvidence(source, now);
      // A short day part may only be resolvable when paired with its clock.
      // A separately resolvable date must agree with the complete literal.
      if (!combined || combined.suggestedTime || (day && combined.date !== day.date)) return null;
      args.set("source", JSON.stringify(fullClock));
      args.delete("timeSource");
    } else if (clock && overlap) {
      const combined = scheduleEvidence(source, now);
      const separate = scheduleEvidence(clock, now, true);
      if (!combined || !separate || combined.suggestedTime || separate.suggestedTime ||
          combined.time !== separate.time || !source.endsWith(clock)) return null;
      args.delete("timeSource");
    }
    const offset = args.get("offsetDays");
    if (offset !== undefined && (!/^[1-9][0-9]?$/.test(offset) || Number(offset) > 31 || !Number.isFinite(now.getTime()))) return null;
    const quote = fullClock ?? (clock && !overlap ? source + clock : source);
    let evidence = scheduleEvidence(quote, now);
    if (offset !== undefined) {
      const day = new Date(now);
      day.setDate(day.getDate() + Number(offset));
      if (evidence) {
        if (evidence.date !== localDay(day)) return null;
        args.delete("offsetDays");
      } else {
        evidence = scheduleEvidence(localDay(day) + " " + (clock ?? ""), now);
      }
    }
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
