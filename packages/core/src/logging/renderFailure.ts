import type { LogFields } from "./logSanitizer";

export const RENDER_FAILURE_MESSAGE = "应用发生意外错误，请重试或导出诊断日志";

const REASON_CODE = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/;

export interface RenderFailureNotice {
  readonly message: string;
  readonly requestId: string;
}

export function newRenderFailureRequestId(nowMs: number): string {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    throw new Error(
      "newRenderFailureRequestId 需要非负安全整数时间戳。见 ARCHITECTURE.md 第 11 节。",
    );
  }
  return `err_${nowMs}`;
}

export function formatRenderFailure(nowMs: number): RenderFailureNotice {
  return {
    message: RENDER_FAILURE_MESSAGE,
    requestId: newRenderFailureRequestId(nowMs),
  };
}

export function renderFailureReasonCode(errorName: string): string {
  const name = errorName.trim();
  if (!REASON_CODE.test(name)) {
    return "Error";
  }
  return name;
}

export function renderFailureLogFields(errorName: string): LogFields {
  return { reason_code: renderFailureReasonCode(errorName) };
}
