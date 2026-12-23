import { describe, expect, it } from "vitest";
import type { AppLogger } from "../src/logging/logger";
import { LogLine } from "../src/logging/logger";
import { LogSanitizer, isSensitiveLogKey } from "../src/logging/logSanitizer";

describe("log sanitizer", () => {
  it("strips secret fields and collapses newlines (AC-16)", () => {
    const cleaned = LogSanitizer.redact({
      reason_code: "empty_body",
      apiKey: "k",
      api_key: "k2",
      "api-key": "k3",
      authorization: "Bearer x",
      token: "t",
      access_token: "t2",
      password: "p",
      secret: "s",
      note: "line1\nline2",
    });
    expect(cleaned).toEqual({
      reason_code: "empty_body",
      note: "line1 line2",
    });
    expect(JSON.stringify(cleaned)).not.toContain("Bearer");
  });

  it("formats one ARCH section 11 line and keeps request_id", () => {
    const lines: string[] = [];
    const logger: AppLogger = {
      error(event, requestId, module, fields) {
        lines.push(
          LogLine.format({
            timestamp: "2026-12-23T00:00:00.000Z",
            level: "ERROR",
            event,
            requestId,
            module,
            fields,
          }),
        );
      },
      warn() {
        throw new Error("warn not used");
      },
      info() {
        throw new Error("info not used");
      },
    };
    logger.error("ai_request_failed", "req_phase0", "core.logging", {
      reason_code: "empty_body",
      apiKey: "k",
      note: "a\nb",
    });
    expect(lines).toEqual([
      "2026-12-23T00:00:00.000Z | ERROR | ai_request_failed | req_phase0 | core.logging | reason_code=empty_body note=a b",
    ]);
    const line = lines[0] ?? "";
    expect(line.includes("\n")).toBe(false);
    expect(line.includes("apiKey")).toBe(false);
    expect(() =>
      LogLine.format({
        timestamp: "2026-12-23T00:00:00.000Z",
        level: "ERROR",
        event: "ai_request_failed",
        requestId: "  ",
        module: "core.logging",
      }),
    ).toThrow(/request_id/);
  });

  it("strips finance and AI privacy keys but keeps char and count counters", () => {
    const cleaned = LogSanitizer.redact({
      amount_minor: 100,
      balance: 1,
      merchant: "m",
      prompt: "p",
      reasoning: "r",
      card: "4111",
      counterparty: "c",
      content: "body",
      thought: "t",
      image: "bytes",
      reasoning_chars: 12,
      out_chars: 3,
      in_chars: 4,
      selected_count: 2,
      item_count: 5,
      reason_code: "empty_body",
    });
    expect(cleaned).toEqual({
      reasoning_chars: "12",
      out_chars: "3",
      in_chars: "4",
      selected_count: "2",
      item_count: "5",
      reason_code: "empty_body",
    });
    expect(isSensitiveLogKey("amountMinor")).toBe(true);
    expect(isSensitiveLogKey("reasoningChars")).toBe(false);
    expect(isSensitiveLogKey("apiKey")).toBe(true);
  });
});
