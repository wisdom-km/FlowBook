export const assistantTools = {
  "account.lookup": { permission: "current-personal-book", risk: "read", reversible: false },
  "ledger.simulate": { permission: "current-personal-book", risk: "preview", reversible: false },
} as const;

export type AssistantToolCall =
  | { readonly name: "account.lookup"; readonly arguments: { readonly reference: string } }
  | { readonly name: "ledger.simulate"; readonly arguments: { readonly amountMinor: number } };

export type AssistantToolReply =
  | { readonly transport: "native"; readonly finished: boolean; readonly calls: readonly unknown[] }
  | { readonly transport: "json"; readonly finished: boolean; readonly text: string };

export interface ReminderProposalTarget {
  readonly targetKind: "reference" | "explicit";
  readonly targetSource: string;
  readonly targetTitle?: string;
  readonly targetDate?: string;
  readonly targetDateSource?: string;
  readonly targetTime?: string;
  readonly targetTimeSource?: string;
}

export type AssistantDecision =
  | { readonly kind: "tool"; readonly call: AssistantToolCall; readonly source: string; readonly superseded?: string }
  | { readonly kind: "reminder-list"; readonly date: string; readonly source: string; readonly querySource: string; readonly offsetDays?: number; readonly targetTitle?: string }
  | { readonly kind: "reminder-copy-selection"; readonly reference: "R1"; readonly source: string }
  | { readonly kind: "reminder-create"; readonly date: string; readonly time?: string; readonly title: string; readonly source: string;
    readonly claim: string; readonly commitment: "explicit" | "uncertain"; readonly independentSource?: string }
  | ({ readonly kind: "reminder"; readonly action: "reschedule"; readonly reference: "R1"; readonly time: string; readonly source: string } & ReminderProposalTarget)
  | ({ readonly kind: "reminder"; readonly action: "cancel"; readonly reference: "R1"; readonly source: string } & ReminderProposalTarget)
  | ({ readonly kind: "reminder"; readonly action: "snooze"; readonly reference: "R1"; readonly source: string } & ReminderProposalTarget)
  | { readonly kind: "reminder"; readonly action: "undo"; readonly reference: "R1"; readonly source: string }
  | ({ readonly kind: "reminder"; readonly action: "copy"; readonly reference: "R1"; readonly date?: string; readonly source: string } & ReminderProposalTarget)
  | { readonly kind: "answer" | "none" }
  | { readonly kind: "clarify"; readonly reason?: "amount" | "account" | "intent" };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

type WireObject = ReadonlyMap<string, string | WireObject>;

// The tool protocol needs only objects, strings and positive integer tokens.
// Decode keys before checking duplicates, and keep number tokens until validation.
function readWireObject(source: string, nested = false): WireObject | null {
  const token = /[ \t\r\n]*("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|[1-9][0-9]*|[{}:,])/y;
  function next(): string | undefined {
    return token.exec(source)?.[1];
  }
  function object(first: string | undefined, allowNested: boolean): WireObject | null {
    if (first !== "{") return null;
    const fields = new Map<string, string | WireObject>();
    let key = next();
    if (key === "}") return fields;
    while (key?.startsWith('"')) {
      const decoded: string = JSON.parse(key);
      if (fields.has(decoded) || next() !== ":") return null;
      const value = next();
      const field = value === "{" && allowNested ? object(value, false) :
        value && (value.startsWith('"') || /^[1-9]/.test(value)) ? value : null;
      if (field === null) return null;
      fields.set(decoded, field);
      const separator = next();
      if (separator === "}") return fields;
      if (separator !== ",") return null;
      key = next();
    }
    return null;
  }
  const fields = object(next(), nested);
  return fields && /^[ \t\r\n]*$/.test(source.slice(token.lastIndex)) ? fields : null;
}

function stringToken(value: string | WireObject | undefined): unknown {
  return typeof value === "string" && value.startsWith('"') ? JSON.parse(value) : undefined;
}

function reminderTarget(args: WireObject, base: number, compactCopy = false): ReminderProposalTarget | null {
  const targetTitle = stringToken(args.get("targetTitle"));
  const hasKind = args.has("targetKind");
  const hasSource = args.has("targetSource");
  const targetKind = compactCopy && !hasKind ? (targetTitle === undefined ? "reference" : "explicit") : stringToken(args.get("targetKind"));
  const targetSource = compactCopy && !hasSource ? targetTitle : stringToken(args.get("targetSource"));
  if (typeof targetSource !== "string" || !targetSource.trim() || targetSource.length > 2000) return null;
  if (targetKind !== "reference" && targetKind !== "explicit") return null;
  const targetDate = stringToken(args.get("targetDate"));
  const targetDateSource = stringToken(args.get("targetDateSource"));
  const targetTime = stringToken(args.get("targetTime"));
  const targetTimeSource = stringToken(args.get("targetTimeSource"));
  const hasDate = args.has("targetDate");
  const hasDateSource = args.has("targetDateSource");
  const hasTime = args.has("targetTime");
  const hasTimeSource = args.has("targetTimeSource");
  const hasTitle = args.has("targetTitle");
  if ((targetKind === "explicit" && !hasTitle) || (targetKind === "reference" && hasTitle && !compactCopy)) return null;
  if (args.size !== base + Number(hasKind) + Number(hasSource) + Number(hasTitle) + Number(hasDate) + Number(hasTime) + Number(hasDateSource) + Number(hasTimeSource) ||
      (hasTitle && (typeof targetTitle !== "string" || !targetTitle.trim() || targetTitle.length > 120)) ||
      (hasDate && (typeof targetDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate))) ||
      (hasDateSource && ((!hasDate && !compactCopy) || typeof targetDateSource !== "string" || !targetDateSource.trim() || targetDateSource.length > 100)) ||
      (hasTimeSource && ((!hasTime && !compactCopy) || typeof targetTimeSource !== "string" || !targetTimeSource.trim() || targetTimeSource.length > 100)) ||
      (hasTime && (typeof targetTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(targetTime)))) return null;
  return { targetKind, targetSource, ...(typeof targetTitle === "string" ? { targetTitle } : {}),
    ...(typeof targetDateSource === "string" ? { targetDateSource } : {}),
    ...(typeof targetTimeSource === "string" ? { targetTimeSource } : {}),
    ...(typeof targetDate === "string" ? { targetDate } : {}), ...(typeof targetTime === "string" ? { targetTime } : {}) };
}

function fromWire(name: unknown, fields: WireObject | null): AssistantToolCall | null {
  if (fields?.size !== 1) return null;
  if (name === "account.lookup") {
    return parseToolCall({ name, arguments: { reference: stringToken(fields.get("reference")) } });
  }
  if (name !== "ledger.simulate") return null;
  const amount = fields.get("amountMinor");
  if (typeof amount !== "string" || !/^[1-9][0-9]*$/.test(amount)) return null;
  return parseToolCall({ name, arguments: { amountMinor: Number(amount) } });
}

export function parseToolCall(value: unknown): AssistantToolCall | null {
  const envelope = record(value);
  if (!envelope || Object.keys(envelope).length !== 2 || !Object.hasOwn(envelope, "name") ||
      !Object.hasOwn(envelope, "arguments")) return null;
  const { name } = envelope;
  if (name !== "account.lookup" && name !== "ledger.simulate") return null;
  const input = envelope.arguments;
  if (typeof input === "string") return fromWire(name, readWireObject(input));
  const fields = record(input);
  if (!fields || Object.keys(fields).length !== 1) return null;
  if (name === "account.lookup") {
    const reference = fields.reference;
    return Object.hasOwn(fields, "reference") && typeof reference === "string" && /^A[1-9]\d{0,3}$/.test(reference)
      ? { name, arguments: { reference } } : null;
  }
  const amountMinor = fields.amountMinor;
  return Object.hasOwn(fields, "amountMinor") && typeof amountMinor === "number" &&
    Number.isSafeInteger(amountMinor) && amountMinor > 0
    ? { name, arguments: { amountMinor } } : null;
}

export function readAssistantToolReply(reply: AssistantToolReply): AssistantToolCall | null {
  try {
    if (reply?.finished !== true) return null;
    if (reply.transport === "native") {
      if (!Array.isArray(reply.calls) || reply.calls.length !== 1) return null;
      const call = record(reply.calls[0]);
      // A decoded arguments object has already lost spelling and duplicate keys.
      return typeof call?.arguments === "string" ? parseToolCall(call) : null;
    }
    if (reply.transport !== "json" || typeof reply.text !== "string") return null;
    const fields = readWireObject(reply.text, true);
    const args = fields?.get("arguments");
    return fields?.size === 2 && args && typeof args !== "string"
      ? fromWire(stringToken(fields.get("name")), args) : null;
  } catch {
    return null;
  }
}

export function readAssistantDecision(reply: AssistantToolReply): AssistantDecision | null {
  if (!reply.finished) return null;
  let name: unknown;
  let args: WireObject | null = null;
  if (reply.transport === "native") {
    const call = reply.calls.length === 1 ? record(reply.calls[0]) : null;
    if (!call || Object.keys(call).length !== 2 || typeof call.arguments !== "string") return null;
    name = call.name;
    args = readWireObject(call.arguments);
  } else {
    const fields = readWireObject(reply.text, true);
    const kind = stringToken(fields?.get("kind"));
    const reason = stringToken(fields?.get("reason"));
    const hasReason = reason === "amount" || reason === "account" || reason === "intent";
    if (kind === "clarify" && hasReason && fields?.size === 2) return { kind, reason };
    if ((kind === "answer" || kind === "clarify" || kind === "none") &&
        (fields?.size === 1 || (fields?.size === 2 && typeof stringToken(fields.get("text")) === "string"))) return { kind };
    const raw = fields?.get("arguments");
    if (fields?.size !== 2 || !raw || typeof raw === "string") return null;
    name = stringToken(fields.get("name"));
    args = raw;
  }
  const source = stringToken(args?.get("source"));
  const superseded = stringToken(args?.get("superseded"));
  if (!args || typeof source !== "string" || !source.trim() || source.length > 2000) return null;
  if (name === "reminder.create") {
    const date = stringToken(args.get("date"));
    const time = stringToken(args.get("time"));
    const title = stringToken(args.get("title"));
    const claim = stringToken(args.get("claim"));
    const independentSource = stringToken(args.get("independentSource"));
    const commitment = stringToken(args.get("commitment"));
    const hasTime = args.has("time");
    const hasIndependent = args.has("independentSource");
    return args.size === 5 + Number(hasTime) + Number(hasIndependent) && typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      (!hasTime || (typeof time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) &&
      typeof claim === "string" && claim.trim().length > 0 && claim.length <= 2000 &&
      (commitment === "explicit" || commitment === "uncertain") &&
      (!hasIndependent || (typeof independentSource === "string" && independentSource.trim().length > 0 && independentSource.length <= 2000)) &&
      typeof title === "string" && title.trim() === title && title.length > 0 && title.length <= 120
      ? { kind: "reminder-create", date, title, source, claim, commitment, ...(typeof time === "string" ? { time } : {}),
        ...(typeof independentSource === "string" ? { independentSource } : {}) } : null;
  }
  if (name === "reminder.list") {
    const date = stringToken(args.get("date"));
    const offset = args.get("offsetDays");
    const title = stringToken(args.get("targetTitle"));
    const scope = stringToken(args.get("scope"));
    const querySource = stringToken(args.get("querySource"));
    if (args.size !== 4 + Number(args.has("offsetDays")) + Number(scope === "item") ||
        (scope !== "day" && scope !== "item") || typeof querySource !== "string" || !querySource.trim() || querySource.length > 2000 ||
        typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        (scope === "item" ? typeof title !== "string" || !title.trim() || title.length > 120 : args.has("targetTitle"))) return null;
    const target = typeof title === "string" ? { targetTitle: title } : {};
    if (!args.has("offsetDays")) return { kind: "reminder-list", date, source, querySource, ...target };
    return typeof offset === "string" && /^(?:[0-9]|[12][0-9]|3[01])$/.test(offset)
      ? { kind: "reminder-list", date, source, querySource, offsetDays: Number(offset), ...target } : null;
  }
  if (name === "reminder.reschedule") {
    const ref = stringToken(args.get("reference"));
    const time = stringToken(args.get("time"));
    const target = reminderTarget(args, 3);
    return target && ref === "R1" && typeof time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
      ? { kind: "reminder", action: "reschedule", reference: ref, time, source, ...target } : null;
  }
  if (name === "reminder.cancel" || name === "reminder.snooze") {
    const target = reminderTarget(args, 2);
    return target && stringToken(args.get("reference")) === "R1"
      ? { kind: "reminder", action: name === "reminder.cancel" ? "cancel" : "snooze", reference: "R1", source, ...target } : null;
  }
  if (name === "reminder.undo") {
    return args.size === 2 && stringToken(args.get("reference")) === "R1"
      ? { kind: "reminder", action: "undo", reference: "R1", source } : null;
  }
  if (name === "reminder.copy") {
    if (args.size === 2 && stringToken(args.get("reference")) === "R1") {
      return { kind: "reminder-copy-selection", reference: "R1", source };
    }
    const date = stringToken(args.get("date"));
    const hasDate = args.has("date");
    const target = reminderTarget(args, 2 + Number(hasDate), true);
    return target && stringToken(args.get("reference")) === "R1" && (!hasDate || (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)))
      ? { kind: "reminder", action: "copy", reference: "R1", ...(typeof date === "string" ? { date } : {}), source, ...target } : null;
  }
  if (args.has("superseded") && (name !== "ledger.simulate" || typeof superseded !== "string" ||
      !superseded.trim() || superseded.length > 2000)) return null;
  const payload = new Map(args);
  payload.delete("source");
  payload.delete("superseded");
  const call = fromWire(name, payload);
  return call ? { kind: "tool", call, source, ...(typeof superseded === "string" ? { superseded } : {}) } : null;
}
