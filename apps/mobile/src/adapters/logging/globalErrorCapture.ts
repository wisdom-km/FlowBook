import { type AppLogger } from "@flowbook/core";

const MODULE = "mobile.app";

type ErrorHandler = (error: unknown, isFatal?: boolean) => void;

interface ErrorUtilsLike {
  getGlobalHandler?: () => ErrorHandler | undefined;
  setGlobalHandler: (handler: ErrorHandler) => void;
}

interface RejectionEvent {
  reason?: unknown;
}

export interface ErrorHost {
  ErrorUtils?: ErrorUtilsLike;
  addEventListener?: (type: "unhandledrejection", listener: (event: RejectionEvent) => void) => void;
  removeEventListener?: (type: "unhandledrejection", listener: (event: RejectionEvent) => void) => void;
}

export interface GlobalErrorCaptureOptions {
  readonly logger: AppLogger;
  readonly platform: string;
  readonly appVersion: string;
  readonly makeRequestId: () => string;
  readonly host?: ErrorHost;
}

function errorCode(error: unknown): string {
  if (error instanceof Error && error.name.trim().length > 0) {
    return error.name;
  }
  return "Error";
}

export function installGlobalErrorCapture(options: GlobalErrorCaptureOptions): () => void {
  const host = options.host ?? (globalThis as ErrorHost);
  const utils = host.ErrorUtils;
  const previous = utils?.getGlobalHandler?.();
  if (utils) {
    utils.setGlobalHandler((error, isFatal) => {
      options.logger.error("js_unhandled_error", options.makeRequestId(), MODULE, {
        version: options.appVersion,
        platform: options.platform,
        error_code: errorCode(error),
        fatal: isFatal === true,
      });
      previous?.(error, isFatal);
    });
  }
  const onRejection = (event: RejectionEvent): void => {
    options.logger.error("js_unhandled_rejection", options.makeRequestId(), MODULE, {
      version: options.appVersion,
      platform: options.platform,
      error_code: errorCode(event.reason),
    });
  };
  const add = host.addEventListener;
  const remove = host.removeEventListener;
  if (typeof add === "function") {
    add("unhandledrejection", onRejection);
  }
  return () => {
    if (utils && previous) {
      utils.setGlobalHandler(previous);
    }
    if (typeof remove === "function") {
      remove("unhandledrejection", onRejection);
    }
  };
}
