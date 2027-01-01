import { withinAssistantDeadline } from "./assistantDeadline";
import { readPersonalPostingReview, type AiGatewayPort, type AppLogger, type ModelEndpoint } from "@flowbook/core";
import type { ProviderResponse } from "./openAiToolGateway";

export function bindPersonalPostingReview(endpoint: ModelEndpoint,
  post: (body: unknown, signal: AbortSignal) => Promise<Response>, allowed: (requestId: string) => boolean,
  lowReasoning: boolean, logger?: AppLogger, jsonObject = false): NonNullable<AiGatewayPort["verifyPersonalPosting"]> {
  return async ({ requestId, text, remainingMs }) => {
    if (remainingMs <= 0 || !allowed(requestId)) return null;
    const started = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), remainingMs);
    let reason = "invalid_review";
    try {
      const reply = await withinAssistantDeadline(controller.signal, post({
        model: endpoint.model, stream: false, max_tokens: 768,
        ...(jsonObject ? { response_format: { type: "json_object" } } : {}),
        ...(lowReasoning ? { reasoning_effort: "low" } : {}),
        messages: [
          { role: "system", content: '独立判断用户最后明确要求的软件行为。只有已发生、单笔、人民币、明确要求记入本机个人账本，才答 {"verdict":"allow","direction":"income或expense或repayment","intent":"record","settlement":"occurred","scope":"single","currency":"CNY"}。金额可用元或块表示。A编号是已脱敏账户。信用消费属expense，已实际偿还信用欠款仅属repayment，原句须含两个不同账户。要求实际转钱、未付、未给还款来源、普通转账都拒绝。计划、咨询、条件、转述、撤回、否定、更正、合并多笔、仅演练或意图不明均答 {"verdict":"deny"}。只输出以上 JSON，allow 严格六字段，deny 仅 verdict。不得附加账户、金额或解释。' },
          { role: "user", content: JSON.stringify({ utterance: text }) },
        ],
      }, controller.signal));
      if (!reply.ok || controller.signal.aborted) { reason = reply.status === 429 ? "rate_limit" : "http_failed"; return null; }
      const response = await withinAssistantDeadline(controller.signal, reply.json()) as ProviderResponse;
      if (performance.now() - started >= remainingMs) { reason = "timeout"; return null; }
      const choice = response.choices?.length === 1 ? response.choices[0] : undefined;
      if (controller.signal.aborted || choice?.finish_reason !== "stop" || typeof choice.message?.content !== "string" ||
          (choice.message.tool_calls && choice.message.tool_calls.length > 0)) return null;
      const result = readPersonalPostingReview(choice.message.content);
      reason = result?.verdict ?? "invalid_review";
      return result;
    } catch {
      reason = controller.signal.aborted ? "timeout" : "transport";
      return null;
    } finally {
      clearTimeout(timeout);
      logger?.info("assistant_posting_review", requestId, "mobile.assistant", { reason_code: reason, duration_ms: Math.round(performance.now() - started) });
    }
  };
}
