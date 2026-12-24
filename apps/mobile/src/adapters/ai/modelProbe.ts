import {
  REASON,
  domainError,
  err,
  ok,
  type AppLogger,
  type DomainError,
  type LogFields,
  type ModelProbeRequest,
  type ModelProbeSuccess,
  type Result,
} from "@flowbook/core";

const MODULE = "mobile.ai";
const PROBE_TIMEOUT_MS = 10_000;

interface ProbeInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

export type ProbeFetch = (url: string, init: ProbeInit) => Promise<Response>;

export interface ProbeInput {
  readonly request: ModelProbeRequest;
  readonly logger: AppLogger;
  readonly fetchFn: ProbeFetch;
  readonly now: () => number;
}

function fields(input: {
  readonly role: "chat" | "vision";
  readonly model: string;
  readonly durationMs: number;
  readonly inChars: number;
  readonly outChars: number;
  readonly httpStatus: number | null;
  readonly drop: string | null;
}): LogFields {
  return {
    mode: input.role,
    model: input.model,
    duration_ms: input.durationMs,
    in_chars: input.inChars,
    out_chars: input.outChars,
    reasoning_chars: 0,
    finish_reason: null,
    http_status: input.httpStatus,
    drop: input.drop,
    truncated: false,
    gear: "off",
  };
}

export async function probeModelConnection(input: ProbeInput): Promise<Result<ModelProbeSuccess, DomainError>> {
  const started = input.now();
  const request = input.request;
  const body = JSON.stringify({
    model: request.model,
    messages: [{ role: "user", content: "ping" }],
    max_tokens: 8,
    stream: false,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const base = request.baseUrl.replace(/\/+$/u, "");
  try {
    const response = await input.fetchFn(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${request.apiKey}`,
        "content-type": "application/json",
      },
      body,
      signal: controller.signal,
    });
    const durationMs = input.now() - started;
    if (!response.ok) {
      input.logger.error("ai_request_failed", request.requestId, MODULE, fields({
        role: request.role,
        model: request.model,
        durationMs,
        inChars: 4,
        outChars: 0,
        httpStatus: response.status,
        drop: "http",
      }));
      return err(domainError(REASON.gatewayFailed, `http:${response.status}`));
    }
    let outChars = 0;
    try {
      outChars = (await response.text()).length;
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }
      outChars = 0;
    }
    input.logger.info("ai_request_done", request.requestId, MODULE, fields({
      role: request.role,
      model: request.model,
      durationMs,
      inChars: 4,
      outChars,
      httpStatus: response.status,
      drop: null,
    }));
    return ok({ durationMs, httpStatus: response.status });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
    input.logger.error("ai_request_failed", request.requestId, MODULE, fields({
      role: request.role,
      model: request.model,
      durationMs: input.now() - started,
      inChars: 4,
      outChars: 0,
      httpStatus: null,
      drop: timeout ? "timeout" : "offline",
    }));
    return err(domainError(REASON.gatewayFailed, timeout ? "timeout" : "network"));
  } finally {
    clearTimeout(timer);
  }
}
