export const THINKING_OUTPUT_BUDGET = Object.freeze({
  low: 4096,
  medium: 6144,
  high: 8192,
  off: 3072,
});

export interface StreamFrame {
  readonly finish_reason?: unknown;
  readonly delta?: unknown;
  readonly reasoning_chars?: unknown;
}

export interface StreamTail {
  readonly finishReason: string | null;
  readonly deltaText: string;
  readonly reasoningChars: number;
}

export interface ThinkingRetry {
  readonly retryWithoutThinking: boolean;
  readonly persistDowngrade: false;
}

export interface DraftCard {
  readonly direction?: "income" | "expense";
  readonly txDate?: string;
  readonly currency?: string;
  readonly accountHint?: string;
  readonly title: string;
  readonly amountMinor: number | null;
  readonly workspaceType: "personal" | "company" | null;
}

export interface ReplyAction {
  readonly type: string;
  readonly payload: string;
}

export interface UnpackedReply {
  readonly say: string;
  readonly draftCards: readonly DraftCard[];
  readonly suggestedWorkspaceType: "personal" | "company" | null;
  readonly actions: readonly ReplyAction[];
  readonly truncated: boolean;
}

export function readFinishReason(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value === "null") {
    return null;
  }
  return value;
}

export function readStreamTail(frame: StreamFrame): StreamTail {
  const finishReason = readFinishReason(frame.finish_reason);
  const deltaText = typeof frame.delta === "string" ? frame.delta : "";
  const reasoningChars =
    typeof frame.reasoning_chars === "number" && Number.isSafeInteger(frame.reasoning_chars) && frame.reasoning_chars > 0
      ? frame.reasoning_chars
      : 0;
  return { finishReason, deltaText, reasoningChars };
}

export function decideThinkingRetry(input: {
  readonly text: string;
  readonly finishReason: string | null;
  readonly reasoningChars: number;
}): ThinkingRetry {
  const empty = input.text.trim().length === 0;
  const burned = empty && input.finishReason === "length" && input.reasoningChars > 0;
  return { retryWithoutThinking: burned, persistDowngrade: false };
}

function workspaceHint(value: unknown): "personal" | "company" | null {
  return value === "personal" || value === "company" ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asCards(value: unknown): DraftCard[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const cards: DraftCard[] = [];
  for (const item of value) {
    const record = asRecord(item);
    if (!record || typeof record.title !== "string") {
      continue;
    }
    const amount = record.amountMinor;
    if (amount !== null && amount !== undefined && (typeof amount !== "number" || !Number.isSafeInteger(amount))) {
      continue;
    }
    cards.push({
      ...(record.direction === "income" || record.direction === "expense" ? { direction: record.direction } : {}),
      ...(typeof record.txDate === "string" ? { txDate: record.txDate } : {}),
      ...(typeof record.currency === "string" ? { currency: record.currency } : {}),
      ...(typeof record.accountHint === "string" ? { accountHint: record.accountHint } : {}),
      title: record.title,
      amountMinor: amount === null || amount === undefined ? null : amount,
      workspaceType: workspaceHint(record.workspaceType),
    });
  }
  return cards;
}

function asActions(value: unknown): ReplyAction[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const actions: ReplyAction[] = [];
  for (const item of value) {
    const record = asRecord(item);
    if (!record || typeof record.type !== "string" || typeof record.payload !== "string") {
      continue;
    }
    actions.push({ type: record.type, payload: record.payload });
  }
  return actions;
}

const SIMPLE_ESCAPE: Readonly<Record<string, string>> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

function decodeSayPrefix(body: string): string {
  let out = "";
  let index = 0;
  while (index < body.length) {
    const char = body[index];
    if (char === '"') {
      break;
    }
    if (char !== "\\") {
      out += char;
      index += 1;
      continue;
    }
    const next = body[index + 1];
    if (next === undefined) {
      break;
    }
    if (next === "u") {
      const hex = body.slice(index + 2, index + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        break;
      }
      out += String.fromCharCode(Number.parseInt(hex, 16));
      index += 6;
      continue;
    }
    const decoded = SIMPLE_ESCAPE[next];
    if (decoded === undefined) {
      break;
    }
    out += decoded;
    index += 2;
  }
  return out;
}

function closedSay(raw: string): string {
  const match = /"say"\s*:\s*"/.exec(raw);
  if (!match) {
    return "";
  }
  return decodeSayPrefix(raw.slice(match.index + match[0].length));
}

const CARD_SAY = "请确认这笔记账草稿。";
const FENCE = /^```(?:json)?[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/i;

function peelUnclosedFence(trimmed: string): string {
  const jsonOpen = /^```json\b/i.exec(trimmed);
  if (jsonOpen) {
    return trimmed.slice(jsonOpen[0].length).replace(/^[ \t]*\r?\n/, "").replace(/\r?\n?```[ \t]*$/, "").trim();
  }
  if (!trimmed.startsWith("```")) {
    return trimmed;
  }
  const lineBreak = /\r?\n/.exec(trimmed);
  const inline = trimmed.slice(3).trim();
  const afterLine = lineBreak ? trimmed.slice(lineBreak.index + lineBreak[0].length) : inline;
  if (!afterLine.trimStart().startsWith("{") && !inline.startsWith("{")) {
    return trimmed;
  }
  const body = afterLine.trimStart().startsWith("{") ? afterLine : inline;
  return body.replace(/\r?\n?```[ \t]*$/, "").trim();
}

function preparedReply(raw: string): string {
  const trimmed = raw.trim();
  const fenced = FENCE.exec(trimmed);
  if (fenced?.[1] !== undefined) {
    return fenced[1].trim();
  }
  return peelUnclosedFence(trimmed);
}

function unpackComplete(parsed: unknown): UnpackedReply {
  const record = asRecord(parsed);
  if (!record) {
    return {
      say: typeof parsed === "string" ? parsed : "",
      draftCards: [],
      suggestedWorkspaceType: null,
      actions: [],
      truncated: true,
    };
  }
  const draftCards = asCards(record.draftCards);
  const say = typeof record.say === "string" ? record.say : draftCards.length > 0 ? CARD_SAY : "";
  return {
    say,
    draftCards,
    suggestedWorkspaceType: workspaceHint(record.suggestedWorkspaceType),
    actions: asActions(record.actions),
    truncated: false,
  };
}

export function unpackAssistantReply(raw: string): UnpackedReply {
  const text = preparedReply(raw);
  if (!text.startsWith("{")) {
    return { say: text, draftCards: [], suggestedWorkspaceType: null, actions: [], truncated: false };
  }
  try {
    return unpackComplete(JSON.parse(text) as unknown);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    return {
      say: closedSay(text),
      draftCards: [],
      suggestedWorkspaceType: null,
      actions: [],
      truncated: true,
    };
  }
}
