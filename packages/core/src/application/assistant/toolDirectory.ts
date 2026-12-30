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

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

export function parseToolCall(value: unknown): AssistantToolCall | null {
  const envelope = record(value);
  if (!envelope || Object.keys(envelope).length !== 2) return null;
  const { name } = envelope;
  if (name !== "account.lookup" && name !== "ledger.simulate") return null;
  const input = envelope.arguments;
  if (name === "account.lookup") {
    const reference = typeof input === "string"
      ? /^\s*\{\s*"reference"\s*:\s*"(A[1-9]\d{0,3})"\s*\}\s*$/.exec(input)?.[1]
      : record(input)?.reference;
    if (typeof input !== "string" && Object.keys(record(input) ?? {}).length !== 1) return null;
    return typeof reference === "string" && /^A[1-9]\d{0,3}$/.test(reference)
      ? { name, arguments: { reference } } : null;
  }
  const rawAmount = typeof input === "string"
    ? /^\s*\{\s*"amountMinor"\s*:\s*([1-9]\d*)\s*\}\s*$/.exec(input)?.[1]
    : undefined;
  if (typeof input !== "string" && Object.keys(record(input) ?? {}).length !== 1) return null;
  const amountMinor = rawAmount ? Number(rawAmount) : record(input)?.amountMinor;
  return typeof amountMinor === "number" && Number.isSafeInteger(amountMinor) && amountMinor > 0
    ? { name, arguments: { amountMinor } } : null;
}

export function readAssistantToolReply(reply: AssistantToolReply): AssistantToolCall | null {
  if (!reply.finished) return null;
  if (reply.transport === "native") return reply.calls.length === 1 ? parseToolCall(reply.calls[0]) : null;
  try {
    return parseToolCall(JSON.parse(reply.text) as unknown);
  } catch {
    return null;
  }
}
