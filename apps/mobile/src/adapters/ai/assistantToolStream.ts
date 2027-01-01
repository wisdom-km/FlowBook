import { readAssistantDecision, type AssistantDecision, type AssistantToolFrame } from "@flowbook/core";

export async function readToolStream(frames: AsyncIterable<AssistantToolFrame>): Promise<AssistantDecision | {
  readonly kind: "transport-failure"; readonly reason: "timeout" | "transport" | "rate_limit";
} | null> {
  let start: Extract<AssistantToolFrame, { type: "start" }> | undefined;
  let chunks = 0;
  let text = "";
  let finished = false;
  try {
    for await (const frame of frames) {
      if (finished) return null;
      if (frame.type === "failure") return start ? null : { kind: "transport-failure", reason: frame.reason };
      if (frame.type === "start") {
        if (start || (frame.transport !== "native" && frame.transport !== "json")) return null;
        start = frame;
      } else if (!start) {
        return null;
      } else if (frame.type === "chunk") {
        if (frame.index !== chunks++ || typeof frame.text !== "string") return null;
        text += frame.text;
        if (text.length > 4096 || chunks > 256) return null;
      } else if (frame.type === "complete") {
        finished = true;
      } else {
        return null;
      }
    }
  } catch {
    return null;
  }
  if (start?.transport === "native") {
    return readAssistantDecision({ transport: "native", finished, calls: [{ name: start.name, arguments: text }] });
  }
  return readAssistantDecision({ transport: "json", finished, text });
}
