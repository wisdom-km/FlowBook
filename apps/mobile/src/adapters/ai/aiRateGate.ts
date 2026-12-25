import { type AiRateLimiter, type AppLogger, type DomainError } from "@flowbook/core";

const MODULE = "mobile.ai";

export function refuseIfRateLimited(
  gate: AiRateLimiter,
  logger: AppLogger,
  mode: "chat" | "vision",
  requestId: string,
): DomainError | null {
  const decision = gate.allow();
  if (decision.ok) {
    return null;
  }
  logger.warn("ai_request_rate_limited", requestId, MODULE, {
    mode,
    reason_code: decision.error.reasonCode,
  });
  return decision.error;
}
