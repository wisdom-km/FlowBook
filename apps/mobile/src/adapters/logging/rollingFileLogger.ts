import { APP_VERSION, LogLine, type AppLogger, type LogFields, type LogLevel } from "@flowbook/core";
import type { FileSystemPort } from "../storage/fileSystemPort";
import { joinPath } from "../storage/pathJoin";

function encodeText(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

const MODULE = "mobile.logs";
const DAY_BYTES = 524288;
const TAIL_BYTES = 262144;
const FILE_NAME = /^flowbook-(\d{4}-\d{2}-\d{2})\.log$/;

export interface RollingFileLoggerOptions {
  readonly fs: FileSystemPort;
  readonly logsDir: string;
  readonly now: () => Date;
  readonly appVersion?: string;
}

function utf8Size(value: string): number {
  return encodeText(value).byteLength;
}

function keepTail(text: string, maxBytes: number): string {
  if (utf8Size(text) <= maxBytes) {
    return text;
  }
  const ending = text.endsWith("\n");
  const lines = text.split("\n");
  const body = ending ? lines.slice(0, -1) : lines;
  const kept: string[] = [];
  let size = 0;
  for (let index = body.length - 1; index >= 0; index -= 1) {
    const line = body[index] ?? "";
    const piece = utf8Size(`${line}\n`);
    if (piece > maxBytes || size + piece > maxBytes) {
      if (piece > maxBytes) {
        continue;
      }
      break;
    }
    kept.push(line);
    size += piece;
  }
  kept.reverse();
  return kept.length === 0 ? "" : `${kept.join("\n")}\n`;
}

export class RollingFileLogger implements AppLogger {
  private chain: Promise<void> = Promise.resolve();
  private failure: unknown = null;

  constructor(private readonly options: RollingFileLoggerOptions) {}

  error(event: string, requestId: string, module: string, fields?: LogFields): void {
    this.enqueue(() => this.write("ERROR", event, requestId, module, fields));
  }

  warn(event: string, requestId: string, module: string, fields?: LogFields): void {
    this.enqueue(() => this.write("WARN", event, requestId, module, fields));
  }

  info(event: string, requestId: string, module: string, fields?: LogFields): void {
    this.enqueue(() => this.write("INFO", event, requestId, module, fields));
  }

  flush(): Promise<void> {
    const finish = (): void => {
      const error = this.failure;
      this.failure = null;
      if (error) {
        throw error;
      }
    };
    return this.chain.then(finish, finish);
  }

  async exportMergedLogs(requestId: string): Promise<string> {
    if (requestId.trim().length === 0) {
      throw new Error("导出日志必须带 request_id。见 ARCHITECTURE.md 第 11 节。");
    }
    this.info("log_export_done", requestId, MODULE);
    await this.flush();
    const today = this.dayStamp();
    this.prune(today);
    const yesterday = this.shift(today, -1);
    const older = this.readDay(yesterday);
    const current = this.readDay(today);
    return `${older}${current}`;
  }

  private enqueue(work: () => void): void {
    this.chain = this.chain.then(work).catch((error: unknown) => {
      this.failure = error;
    });
  }

  private dayStamp(): string {
    return this.options.now().toISOString().slice(0, 10);
  }

  private shift(stamp: string, days: number): string {
    const [year, month, day] = stamp.split("-");
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  private fileFor(stamp: string): string {
    return joinPath(this.options.logsDir, `flowbook-${stamp}.log`);
  }

  private prune(today = this.dayStamp()): void {
    const cutoff = this.shift(today, -1);
    for (const name of this.options.fs.list(this.options.logsDir)) {
      const found = FILE_NAME.exec(name);
      const stamp = found?.[1];
      if (stamp && stamp < cutoff) {
        this.options.fs.remove(joinPath(this.options.logsDir, name));
      }
    }
  }

  private readDay(stamp: string): string {
    const bytes = this.options.fs.readBytes(this.fileFor(stamp));
    return bytes ? decodeText(bytes) : "";
  }

  private withVersion(fields?: LogFields): LogFields {
    const version = this.options.appVersion ?? APP_VERSION;
    if (fields !== undefined && Object.prototype.hasOwnProperty.call(fields, "version")) {
      return fields;
    }
    return { ...fields, version };
  }

  private write(level: LogLevel, event: string, requestId: string, module: string, fields?: LogFields): void {
    try {
      this.writeLine(level, event, requestId, module, fields);
    } catch (error) {
      this.failure = error;
      throw error;
    }
  }

  private writeLine(level: LogLevel, event: string, requestId: string, module: string, fields?: LogFields): void {
    const now = this.options.now();
    const stamp = now.toISOString().slice(0, 10);
    this.prune(stamp);
    const file = this.fileFor(stamp);
    const prior = this.readDay(stamp);
    const line = LogLine.format({
      timestamp: now.toISOString(),
      level,
      event,
      requestId,
      module,
      fields: this.withVersion(fields),
    });
    let next = `${prior}${line}\n`;
    if (utf8Size(next) > DAY_BYTES) {
      next = keepTail(next, TAIL_BYTES);
    }
    this.options.fs.writeBytes(file, encodeText(next));
  }
}
