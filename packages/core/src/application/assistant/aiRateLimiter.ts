import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";

export const AI_RATE_LIMIT_MESSAGE =
  "AI 调用过于频繁或已达今日保护上限，请稍后再试，并建议在服务商后台设置费用上限。";

const MINUTE_MS = 60_000;

export interface AiRateLimiterOptions {
  readonly now?: () => number;
  readonly maxPerMinute?: number;
  readonly maxPerDay?: number;
}

export interface AiRateLimiter {
  allow(): Result<true, DomainError>;
}

function dayKey(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function createAiRateLimiter(options: AiRateLimiterOptions = {}): AiRateLimiter {
  const now = options.now ?? (() => Date.now());
  const maxPerMinute = options.maxPerMinute ?? 20;
  const maxPerDay = options.maxPerDay ?? 200;
  const stamps: number[] = [];
  return {
    allow(): Result<true, DomainError> {
      const at = now();
      const today = dayKey(at);
      const minuteStart = at - MINUTE_MS;
      const kept = stamps.filter((stamp) => dayKey(stamp) === today || stamp > minuteStart);
      stamps.length = 0;
      let minute = 0;
      let day = 0;
      for (const stamp of kept) {
        stamps.push(stamp);
        if (stamp > minuteStart && stamp <= at) {
          minute += 1;
        }
        if (dayKey(stamp) === today) {
          day += 1;
        }
      }
      if (minute >= maxPerMinute || day >= maxPerDay) {
        return err(domainError(REASON.rateLimited, AI_RATE_LIMIT_MESSAGE));
      }
      stamps.push(at);
      return ok(true);
    },
  };
}
