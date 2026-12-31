import {
  REASON,
  createAiRateLimiter,
  domainError,
  err,
  localDay,
  ok,
  readFinishReason,
  type AiGatewayPort,
  type AppLogger,
  type ChatMessage,
  type DomainError,
  type LogFields,
  type ModelEndpoint,
  type Result,
  type ModelProbeRequest,
  type StreamChatRequest,
  type StreamChatResult,
  type StreamDelta,
  type AiRateLimiter,
  type ThinkingGear,
  type VisionExtractRequest,
  type VisionExtractResult,
} from "@flowbook/core";
import { refuseIfRateLimited } from "./aiRateGate";
import { probeModelConnection } from "./modelProbe";
import { createSseAccumulator, type SseSnapshot } from "./sseStream";
import { bindOpenAiToolGateway, type AssistantProviderOptions } from "./openAiToolGateway";

const MODULE = "mobile.ai";

export interface GatewayRequestInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

export type GatewayFetch = (url: string, init: GatewayRequestInit) => Promise<Response>;

export interface OpenAiGatewayOptions {
  readonly chat: ModelEndpoint;
  readonly vision: ModelEndpoint;
  readonly logger: AppLogger;
  readonly fetchFn?: GatewayFetch;
  readonly assistantStreamFetch?: GatewayFetch;
  readonly now?: () => number;
  readonly timeoutMs?: number;
  readonly rateGate?: AiRateLimiter;
  readonly assistantProvider?: AssistantProviderOptions;
}

interface AiLog {
  readonly mode: "chat" | "vision";
  readonly model: string;
  readonly durationMs: number;
  readonly inChars: number;
  readonly outChars: number;
  readonly reasoningChars: number;
  readonly finishReason: string | null;
  readonly httpStatus: number | null;
  readonly drop: string | null;
  readonly truncated: boolean;
  readonly gear: ThinkingGear;
}

function aiFields(input: AiLog): LogFields {
  return {
    mode: input.mode,
    model: input.model,
    duration_ms: input.durationMs,
    in_chars: input.inChars,
    out_chars: input.outChars,
    reasoning_chars: input.reasoningChars,
    finish_reason: input.finishReason,
    http_status: input.httpStatus,
    drop: input.drop,
    truncated: input.truncated,
    gear: input.gear,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  let text = "";
  for (const part of content) {
    if (typeof part === "string") {
      text += part;
    } else if (isRecord(part) && typeof part.text === "string") {
      text += part.text;
    }
  }
  return text;
}

function charsOf(messages: readonly ChatMessage[]): number {
  let total = 0;
  for (const message of messages) {
    total += message.content.length;
  }
  return total;
}

function endpointUrl(endpoint: ModelEndpoint): string {
  const base = endpoint.baseUrl.replace(/\/+$/u, "");
  return `${base}/chat/completions`;
}

async function readSse(
  response: Response,
  now: () => number,
  onDelta: ((delta: StreamDelta) => void) | undefined,
): Promise<SseSnapshot> {
  const parser = createSseAccumulator({
    onDelta: (snapshot) => {
      onDelta?.({
        text: snapshot.text,
        reasoningText: snapshot.reasoningText,
        reasoningChars: snapshot.reasoningChars,
        outChars: snapshot.outChars,
      });
    },
    now,
  });
  const body = response.body;
  if (!body) {
    return parser.finish();
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let reading = true;
  while (reading) {
    const step = await reader.read();
    if (step.done) {
      parser.push(decoder.decode());
      reading = false;
    } else {
      parser.push(decoder.decode(step.value, { stream: true }));
    }
  }
  return parser.finish();
}

function visionInstruction(schema: "personal" | "company", today: string): string {
  if (schema === "personal") {
    return `只输出一个纯 JSON 对象，不要解释，不要 Markdown。字段：docType（receipt 或 bank_slip）、direction（账户实际入账 income 或扣款 expense，回单方向不明填 null）、accountHint（明确的银行和尾号，未知填 null）、txDate（从票据可确定的交易日期，YYYY-MM-DD；识别设备本机日期为 ${today}，不能当作票据日期；日期无法从票据确定时返回 null）、amountMinor（原币最小单位正整数，JPY 100 填 100，例如 38.50 元填 3850，商品订单有实付金额时优先取实付金额）、currency（3 位 ISO 代码，例如 CNY、HKD 或 USD，JPY 等，不明确填 null，禁止换汇或推测实扣）、merchant（商户名或商品名，简洁明确）、categoryHint（中文分类，例如餐饮、购物、交通、日用、娱乐或订阅）、suggestedWorkspaceType（personal、company 或 null）。`;
  }
  return `只输出一个纯 JSON 对象，不要解释，不要 Markdown。字段：currency（原币 ISO 代码，不明确填 null，禁止换汇或推测实扣）、direction（实际收入 income 或支出 expense，无法辨别填 null）、accountHint（明确的银行和尾号，未知填 null）、docType（vat_special、vat_normal、receipt 或 other）、invoiceNo、invoiceDate（YYYY-MM-DD，图片未标日期时用 ${today}）、sellerName、buyerName、netMinor、taxMinor、grossMinor（原币最小单位整数，JPY 100 填 100，CNY 38.50 填 3850）、taxRateBps（税率基点整数，例如 6% 填 600，无税填 0）。`;
}

export function createOpenAiGateway(options: OpenAiGatewayOptions): AiGatewayPort {
  const fetchFn: GatewayFetch =
    options.fetchFn ??
    ((url, init) => globalThis.fetch(url, { ...init, headers: { ...init.headers } }));
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? 20_000;
  const gate = options.rateGate ?? createAiRateLimiter({ now });
  const downgrade = new Set<string>();

  async function post(endpoint: ModelEndpoint, body: unknown, signal?: AbortSignal, beforeFetch?: () => void, fetchRequest = fetchFn): Promise<Response> {
    const controller = new AbortController();
    const timer = signal ? undefined : setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = endpointUrl(endpoint);
      const init: GatewayRequestInit = {
        method: "POST",
        headers: {
          authorization: `Bearer ${endpoint.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: signal ?? controller.signal,
      };
      beforeFetch?.();
      return await fetchRequest(url, init);
    } finally {
      clearTimeout(timer);
    }
  }

  function write(
    level: "info" | "warn" | "error",
    event: string,
    requestId: string,
    fields: AiLog,
  ): void {
    options.logger[level](event, requestId, MODULE, aiFields(fields));
  }

  const mode = options.chat.assistantToolMode;
  return {
    ...(mode === "native" || mode === "json" || mode === "json-stream" ? {
      proposeAssistantTool: bindOpenAiToolGateway(mode === "json-stream" ? "json" : mode, options.chat.model, (body, signal, beforeFetch) => post(options.chat, body, signal, beforeFetch, mode === "json-stream" ? options.assistantStreamFetch : undefined),
        requestId => refuseIfRateLimited(gate, options.logger, "chat", requestId) === null,
        Math.min(timeoutMs, 10_000), { ...options.assistantProvider, stream: mode === "json-stream" }, options.logger),
    } : {}),
    async testModelConnection(request: ModelProbeRequest) {
      return probeModelConnection({ request, logger: options.logger, fetchFn, now });
    },

    async streamChat(request: StreamChatRequest): Promise<Result<StreamChatResult, DomainError>> {
      const limited = refuseIfRateLimited(gate, options.logger, "chat", request.requestId);
      if (limited !== null) {
        return err(limited);
      }
      const started = now();
      const key = `${options.chat.baseUrl}|${options.chat.model}`;
      const inputChars = charsOf(request.messages);
      const send = async (includeThinking: boolean): Promise<Response> => {
        const body: Record<string, unknown> = {
          model: options.chat.model,
          stream: true,
          messages: request.messages,
          max_tokens: request.maxOutputTokens,
        };
        if (includeThinking) {
          body.reasoning_effort = request.gear;
        }
        return post(options.chat, body);
      };
      const finishLog = (snap: SseSnapshot, status: number, gear: ThinkingGear, drop: string | null): AiLog => ({
        mode: "chat",
        model: options.chat.model,
        durationMs: now() - started,
        inChars: inputChars,
        outChars: snap.outChars,
        reasoningChars: snap.reasoningChars,
        finishReason: snap.finishReason,
        httpStatus: status,
        drop,
        truncated: snap.finishReason === "length",
        gear,
      });
      try {
        const includeThinking = request.gear !== "off" && !downgrade.has(key);
        let response = await send(includeThinking);
        let gear: ThinkingGear = includeThinking ? request.gear : "off";
        let drop: string | null = includeThinking ? null : request.gear === "off" ? null : "thinking_param";
        if (response.status === 400 && includeThinking) {
          downgrade.add(key);
          write("warn", "ai_request_retry", request.requestId, finishLog({
            text: "",
            reasoningText: "",
            outChars: 0,
            reasoningChars: 0,
            finishReason: null,
          }, 400, request.gear, "thinking_param"));
          response = await send(false);
          gear = "off";
          drop = "thinking_param";
        }
        if (!response.ok) {
          write("error", "ai_request_failed", request.requestId, finishLog({
            text: "",
            reasoningText: "",
            outChars: 0,
            reasoningChars: 0,
            finishReason: null,
          }, response.status, gear, drop ?? "http"));
          return err(domainError(REASON.gatewayFailed, `模型请求失败。请求编号 ${request.requestId}。`));
        }
        const snap = await readSse(response, now, request.onDelta);
        const fields = finishLog(snap, response.status, gear, drop);
        write("info", "ai_request_done", request.requestId, fields);
        return ok({
          text: snap.text,
          reasoningText: snap.reasoningText,
          finishReason: snap.finishReason,
          reasoningChars: snap.reasoningChars,
          outChars: snap.outChars,
          inChars: inputChars,
          durationMs: now() - started,
          httpStatus: response.status,
          model: options.chat.model,
          gear,
          truncated: snap.finishReason === "length",
        });
      } catch (error) {
        const drop = error instanceof Error && error.name === "AbortError" ? "timeout" : "offline";
        write("error", "ai_request_failed", request.requestId, {
          mode: "chat",
          model: options.chat.model,
          durationMs: now() - started,
          inChars: inputChars,
          outChars: 0,
          reasoningChars: 0,
          finishReason: null,
          httpStatus: null,
          drop,
          truncated: false,
          gear: request.gear,
        });
        return err(domainError(REASON.gatewayFailed, `模型请求失败。请求编号 ${request.requestId}。`));
      }
    },

    async extractVision(request: VisionExtractRequest): Promise<Result<VisionExtractResult, DomainError>> {
      const limited = refuseIfRateLimited(gate, options.logger, "vision", request.requestId);
      if (limited !== null) {
        return err(limited);
      }
      const started = now();
      const today = request.schema === "personal" ? localDay(new Date(started)) : new Date(now()).toISOString().slice(0, 10);
      const instruction = visionInstruction(request.schema, today);
      const body = {
        model: options.vision.model,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: instruction },
              { type: "image_url", image_url: { url: `data:${request.image.mimeType};base64,${request.image.base64}` } },
            ],
          },
        ],
      };
      try {
        const response = await post(options.vision, body);
        if (!response.ok) {
          write("error", "ai_request_failed", request.requestId, {
            mode: "vision",
            model: options.vision.model,
            durationMs: now() - started,
            inChars: instruction.length,
            outChars: 0,
            reasoningChars: 0,
            finishReason: null,
            httpStatus: response.status,
            drop: "http",
            truncated: false,
            gear: "off",
          });
          return err(domainError(REASON.gatewayFailed, `识图请求失败。请求编号 ${request.requestId}。`));
        }
        let payload: unknown;
        try {
          payload = (await response.json()) as unknown;
        } catch {
          write("error", "ai_request_failed", request.requestId, {
            mode: "vision",
            model: options.vision.model,
            durationMs: now() - started,
            inChars: instruction.length,
            outChars: 0,
            reasoningChars: 0,
            finishReason: null,
            httpStatus: response.status,
            drop: "invalid_body",
            truncated: false,
            gear: "off",
          });
          return err(domainError(REASON.gatewayFailed, `识图结果无法读取。请求编号 ${request.requestId}。`));
        }
        const choice = isRecord(payload) && Array.isArray(payload.choices) ? payload.choices[0] : undefined;
        const message = isRecord(choice) && isRecord(choice.message) ? choice.message : null;
        const text = messageText(message?.content);
        write(text.trim().length === 0 ? "error" : "info", text.trim().length === 0 ? "ai_request_empty" : "ai_request_done", request.requestId, {
          mode: "vision",
          model: options.vision.model,
          durationMs: now() - started,
          inChars: instruction.length,
          outChars: text.length,
          reasoningChars: 0,
          finishReason: isRecord(choice) ? readFinishReason(choice.finish_reason) : null,
          httpStatus: response.status,
          drop: null,
          truncated: false,
          gear: "off",
        });
        return ok({ rawText: text });
      } catch (error) {
        const drop = error instanceof Error && error.name === "AbortError" ? "timeout" : "offline";
        write("error", "ai_request_failed", request.requestId, {
          mode: "vision",
          model: options.vision.model,
          durationMs: now() - started,
          inChars: instruction.length,
          outChars: 0,
          reasoningChars: 0,
          finishReason: null,
          httpStatus: null,
          drop,
          truncated: false,
          gear: "off",
        });
        return err(domainError(REASON.gatewayFailed, `识图请求失败。请求编号 ${request.requestId}。`));
      }
    },
  };
}
