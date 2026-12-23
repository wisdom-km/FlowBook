import { describe, expect, it } from "vitest";
import { LogLine } from "../src/logging/logger";
import {
  RENDER_FAILURE_MESSAGE,
  formatRenderFailure,
  newRenderFailureRequestId,
  renderFailureLogFields,
  renderFailureReasonCode,
} from "../src/logging/renderFailure";

describe("render failure surface", () => {
  it("formats a human notice and an err_ timestamp request id", () => {
    const notice = formatRenderFailure(1_767_000_000_000);
    expect(notice).toEqual({
      message: "应用发生意外错误，请重试或导出诊断日志",
      requestId: "err_1767000000000",
    });
    expect(notice.message).toBe(RENDER_FAILURE_MESSAGE);
    expect(notice.message.includes("at App")).toBe(false);
    expect(notice.requestId.includes("\n")).toBe(false);
    expect(newRenderFailureRequestId(0)).toBe("err_0");
    expect(() => newRenderFailureRequestId(1.5)).toThrow(/ARCHITECTURE\.md 第 11 节/);
    expect(() => newRenderFailureRequestId(-1)).toThrow(/时间戳/);
  });

  it("logs only a class-name reason_code and the same request_id", () => {
    const notice = formatRenderFailure(10);
    expect(renderFailureReasonCode("TypeError")).toBe("TypeError");
    expect(renderFailureReasonCode("")).toBe("Error");
    expect(renderFailureReasonCode("balance is 12.00")).toBe("Error");
    expect(renderFailureLogFields("TypeError")).toEqual({ reason_code: "TypeError" });
    const line = LogLine.format({
      timestamp: "2026-12-23T00:00:00.000Z",
      level: "ERROR",
      event: "ui_render_failed",
      requestId: notice.requestId,
      module: "mobile.ui",
      fields: renderFailureLogFields("TypeError"),
    });
    expect(line).toBe(
      "2026-12-23T00:00:00.000Z | ERROR | ui_render_failed | err_10 | mobile.ui | reason_code=TypeError",
    );
    expect(line.includes("stack")).toBe(false);
  });
});
