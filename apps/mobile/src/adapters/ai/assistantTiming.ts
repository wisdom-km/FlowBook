import type { AppLogger, LogFields } from "@flowbook/core";

export type AssistantTimingStage = "prepared" | "headers" | "first_body_chunk" | "first_content" | "body_read" | "parsed" | "parameters_complete";
type MarkStage = (stage: AssistantTimingStage) => void;

export interface AssistantTiming {
  readonly preparationMs?: number;
  readonly responseHeadersMs?: number;
  readonly firstBodyChunkMs?: number;
  readonly firstContentMs?: number;
  readonly parametersCompleteMs?: number;
  readonly bodyReadMs?: number;
  readonly parseMs?: number;
  readonly elapsedMs: number;
  readonly lastCompletedStage: AssistantTimingStage | "start";
}

export function createAssistantTiming(now = () => performance.now(), started = now()) {
  const stamps: Partial<Record<AssistantTimingStage, number>> = {};
  let lastCompletedStage: AssistantTiming["lastCompletedStage"] = "start";
  function mark(stage: AssistantTimingStage) {
    if (stamps[stage] !== undefined) return;
    stamps[stage] = now();
    lastCompletedStage = stage;
  }
  const interval = (start: number | undefined, end: number | undefined) =>
    start === undefined || end === undefined ? undefined : Math.round(end - start);
  return {
    mark,
    snapshot(): AssistantTiming {
      return {
        preparationMs: interval(started, stamps.prepared),
        responseHeadersMs: interval(stamps.prepared, stamps.headers),
        firstBodyChunkMs: interval(stamps.prepared, stamps.first_body_chunk),
        firstContentMs: interval(stamps.prepared, stamps.first_content),
        parametersCompleteMs: interval(stamps.prepared, stamps.parameters_complete),
        bodyReadMs: interval(stamps.headers, stamps.body_read),
        parseMs: interval(stamps.body_read, stamps.parsed),
        elapsedMs: Math.round(now() - started), lastCompletedStage,
      };
    },
  };
}

export async function readAssistantResponseBody(response: Response, mark: MarkStage, maxBytes?: number): Promise<string | null> {
  const reader = response.body?.getReader?.();
  if (!reader) {
    if (maxBytes !== undefined) return null;
    const body = await response.text();
    mark("body_read");
    return body;
  }
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (part.value.byteLength === 0) continue;
      mark("first_body_chunk");
      bytes += part.value.byteLength;
      if (maxBytes !== undefined && bytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(part.value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  mark("body_read");
  return body;
}


export function writeAssistantTiming(logger: AppLogger, requestId: string, timing: AssistantTiming,
  outcome: "parsed" | "http_failed" | "invalid_json" | "timeout" | "transport"): void {
  const fields: LogFields = {
    outcome, last_stage: timing.lastCompletedStage, elapsed_ms: timing.elapsedMs,
    ...(timing.preparationMs === undefined ? {} : { preparation_ms: timing.preparationMs }),
    ...(timing.responseHeadersMs === undefined ? {} : { response_headers_ms: timing.responseHeadersMs }),
    ...(timing.firstBodyChunkMs === undefined ? {} : { first_body_chunk_ms: timing.firstBodyChunkMs }),
    ...(timing.firstContentMs === undefined ? {} : { first_content_ms: timing.firstContentMs }),
    ...(timing.parametersCompleteMs === undefined ? {} : { parameters_complete_ms: timing.parametersCompleteMs }),
    ...(timing.bodyReadMs === undefined ? {} : { body_read_ms: timing.bodyReadMs }),
    ...(timing.parseMs === undefined ? {} : { parse_ms: timing.parseMs }),
  };
  logger.info("assistant_tool_request_timing", requestId, "mobile.ai", fields);
}
