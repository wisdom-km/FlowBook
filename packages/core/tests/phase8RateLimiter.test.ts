import { describe, expect, it } from "vitest";
import { AI_RATE_LIMIT_MESSAGE, createAiRateLimiter } from "../src/application/assistant/aiRateLimiter";

describe("phase 8 AI rate limiter", () => {
  it("rejects the 21st call inside one minute and allows it after the window slides", () => {
    let now = new Date(2026, 11, 25, 8, 0, 0).getTime();
    const gate = createAiRateLimiter({ now: () => now });
    for (let index = 0; index < 20; index += 1) {
      expect(gate.allow().ok).toBe(true);
    }
    const blocked = gate.allow();
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.reasonCode).toBe("rate_limited");
      expect(blocked.error.message).toBe(AI_RATE_LIMIT_MESSAGE);
    }
    now += 60_000;
    expect(gate.allow().ok).toBe(true);
  });

  it("rejects the 201st call on the same local day and resets after midnight", () => {
    let now = new Date(2026, 11, 25, 10, 0, 0).getTime();
    const gate = createAiRateLimiter({ now: () => now, maxPerMinute: 1000 });
    for (let index = 0; index < 200; index += 1) {
      if (index > 0 && index % 20 === 0) {
        now += 60_000;
      }
      expect(gate.allow().ok).toBe(true);
    }
    now += 60_000;
    const blocked = gate.allow();
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.reasonCode).toBe("rate_limited");
    }
    now = new Date(2026, 11, 26, 0, 1, 0).getTime();
    expect(gate.allow().ok).toBe(true);
  });
});
