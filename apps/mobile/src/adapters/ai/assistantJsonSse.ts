import type { AssistantTimingStage } from "./assistantTiming";

const MAX_WIRE_BYTES = 256_000;

function invalidStream(): never {
  throw new SyntaxError("Invalid assistant JSON event stream");
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export async function readAssistantJsonSse(response: Response, signal: AbortSignal,
  mark: (stage: AssistantTimingStage) => void) {
  if (response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "text/event-stream") invalidStream();
  const reader = response.body?.getReader?.();
  if (!reader) invalidStream();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let buffer = "";
  let data: string[] = [];
  let content = "";
  let stopped = false;
  let complete = false;
  let model: unknown;
  let usage: unknown;
  function consumeLine(line: string) {
    if (line.startsWith("data:")) {
      if (complete) invalidStream();
      data.push(line.slice(5).replace(/^ /, ""));
      return;
    }
    if (line || data.length === 0) return;
    const payload = data.join("\n");
    data = [];
    if (payload.trim() === "[DONE]") {
      if (!stopped || !content.trim()) invalidStream();
      complete = true;
      return;
    }
    const event = record(JSON.parse(payload));
    if (!event || event.error || !Array.isArray(event.choices) || event.choices.length > 1) invalidStream();
    if (typeof event.model === "string") model = event.model;
    if (record(event.usage)) usage = event.usage;
    if (!event.choices.length) return;
    if (stopped) invalidStream();
    const choice = record(event.choices[0]);
    if (!choice || (choice.index !== undefined && choice.index !== 0)) invalidStream();
    const delta = record(choice.delta);
    if (delta?.tool_calls || delta?.function_call) invalidStream();
    if (typeof delta?.content === "string") {
      if (delta.content.trim()) mark("first_content");
      content += delta.content;
    } else if (delta?.content != null) invalidStream();
    if (choice.finish_reason != null) {
      if (choice.finish_reason !== "stop") invalidStream();
      stopped = true;
    }
  }
  try {
    if (signal.aborted) throw new Error("Assistant request aborted");
    while (!complete) {
      const part = await reader.read();
      if (signal.aborted) throw new Error("Assistant request aborted");
      if (part.done) invalidStream();
      if (part.value.byteLength === 0) continue;
      mark("first_body_chunk");
      bytes += part.value.byteLength;
      if (bytes > MAX_WIRE_BYTES) invalidStream();
      buffer += decoder.decode(part.value, { stream: true });
      let end = buffer.indexOf("\n");
      while (end >= 0) {
        consumeLine(buffer.slice(0, end).replace(/\r$/, ""));
        buffer = buffer.slice(end + 1);
        end = buffer.indexOf("\n");
      }
    }
    if ((buffer + decoder.decode()).trim()) invalidStream();
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
  mark("body_read");
  return { model, usage, choices: [{ finish_reason: "stop", message: { content } }] };
}
