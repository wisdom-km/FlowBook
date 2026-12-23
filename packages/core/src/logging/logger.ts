import { LogSanitizer, type LogFields } from "./logSanitizer";

export type { LogFields } from "./logSanitizer";

export type LogLevel = "ERROR" | "WARN" | "INFO";

export interface LogRecord {
  timestamp: string;
  level: LogLevel;
  event: string;
  requestId: string;
  module: string;
  fields?: LogFields;
}

export interface AppLogger {
  error(event: string, requestId: string, module: string, fields?: LogFields): void;
  warn(event: string, requestId: string, module: string, fields?: LogFields): void;
  info(event: string, requestId: string, module: string, fields?: LogFields): void;
}

function cell(value: string): string {
  return LogSanitizer.collapseNewlines(value).replaceAll("|", "/");
}

export const LogLine = {
  format(record: LogRecord): string {
    if (record.requestId.trim().length === 0) {
      throw new Error(
        "LogLine.format 缺少 request_id。失败日志必须带 request_id。见 ARCHITECTURE.md 第 11 节与 RULES.md 第 2 节 L-01。",
      );
    }
    const fields = LogSanitizer.redact(record.fields ?? {});
    const head = [
      cell(record.timestamp),
      cell(record.level),
      cell(record.event),
      cell(record.requestId),
      cell(record.module),
    ].join(" | ");
    const tail = Object.entries(fields)
      .map(([key, value]) => `${cell(key)}=${cell(value)}`)
      .join(" ");
    return tail.length > 0 ? `${head} | ${tail}` : head;
  },
};
