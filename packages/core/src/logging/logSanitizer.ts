export type LogFieldValue = string | number | boolean | null;

export interface LogFields {
  readonly [key: string]: LogFieldValue;
}

const COUNTER_SUFFIXES = new Set(["chars", "count"]);

const BANNED_PIECES = new Set([
  "authorization",
  "token",
  "password",
  "secret",
  "amount",
  "balance",
  "card",
  "merchant",
  "counterparty",
  "prompt",
  "content",
  "reasoning",
  "thought",
  "image",
]);

function piecesOf(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .map((piece) => piece.toLowerCase())
    .filter((piece) => piece.length > 0);
}

export function isSensitiveLogKey(key: string): boolean {
  const pieces = piecesOf(key);
  const last = pieces[pieces.length - 1];
  if (pieces.length > 1 && last !== undefined && COUNTER_SUFFIXES.has(last)) {
    return false;
  }
  if (pieces.includes("api") && pieces.includes("key")) {
    return true;
  }
  const flat = key.replace(/[_-]/g, "").toLowerCase();
  if (flat === "apikey") {
    return true;
  }
  return pieces.some((piece) => BANNED_PIECES.has(piece));
}

export const LogSanitizer = {
  collapseNewlines(value: string): string {
    return value.replace(/\r\n|\r|\n/g, " ");
  },

  redact(fields: LogFields): Record<string, string> {
    const cleaned: Record<string, string> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (isSensitiveLogKey(key)) {
        continue;
      }
      const text = value === null ? "null" : String(value);
      cleaned[this.collapseNewlines(key)] = this.collapseNewlines(text);
    }
    return cleaned;
  },
};
