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

interface PromiseRejectionTrackerOptions {
  allRejections: boolean;
  onUnhandled?: (id: number, error: unknown) => void;
}

export interface ErrorHost {
  ErrorUtils?: ErrorUtilsLike;
  addEventListener?: (type: "unhandledrejection", listener: (event: RejectionEvent) => void) => void;
  removeEventListener?: (type: "unhandledrejection", listener: (event: RejectionEvent) => void) => void;
  HermesInternal?: {
    enablePromiseRejectionTracker?: (options: PromiseRejectionTrackerOptions) => void;
  };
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
  let active = true;
  const utils = host.ErrorUtils;
  const previous = utils?.getGlobalHandler?.();
  const recordRejection = (error: unknown): void => {
    if (!active) {
      return;
    }
    options.logger.error("js_unhandled_rejection", options.makeRequestId(), MODULE, {
      version: options.appVersion,
      platform: options.platform,
      error_code: errorCode(error),
    });
  };
  if (utils) {
    utils.setGlobalHandler((error, isFatal) => {
      if (active) {
        options.logger.error("js_unhandled_error", options.makeRequestId(), MODULE, {
          version: options.appVersion,
          platform: options.platform,
          error_code: errorCode(error),
          fatal: isFatal === true,
        });
      }
      previous?.(error, isFatal);
    });
  }
  const onRejection = (event: RejectionEvent): void => {
    recordRejection(event.reason);
  };
  host.addEventListener?.("unhandledrejection", onRejection);
  host.HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_id, error) => recordRejection(error),
  });
  return () => {
    active = false;
    if (utils && previous) {
      utils.setGlobalHandler(previous);
    }
    host.removeEventListener?.("unhandledrejection", onRejection);
    host.HermesInternal?.enablePromiseRejectionTracker?.({ allRejections: false });
  };
}
