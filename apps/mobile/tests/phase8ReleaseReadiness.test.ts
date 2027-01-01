import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_VERSION, createAiRateLimiter, DB_SCHEMA_VERSION, REASON, THINKING_OUTPUT_BUDGET, domainError, err, type AiRateLimiter, type AppLogger, type LogFields, type StreamChatRequest } from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { createOpenAiGateway, type GatewayFetch } from "../src/adapters/ai/openAiGateway";
import { installGlobalErrorCapture, type ErrorHost } from "../src/adapters/logging/globalErrorCapture";
import { RollingFileLogger } from "../src/adapters/logging/rollingFileLogger";
import { MIGRATIONS, migrate, readUserVersion, rollbackMigration } from "../src/adapters/sqlite/migrations";
import { integer, rowObject, text } from "../src/adapters/sqlite/sqlRows";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";

const here = path.dirname(fileURLToPath(import.meta.url));
const opened: Array<{ db: SqlExecutor; dir: string }> = [];
const dirs: string[] = [];

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.db.closeSync();
    rmSync(item.dir, { recursive: true, force: true });
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function source(rel: string): string {
  return readFileSync(path.join(here, "..", rel), "utf8");
}

function fileDb(): SqlExecutor {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-phase8-"));
  const db = openNodeSqlExecutor(path.join(dir, "ledger.db"));
  opened.push({ db, dir });
  return db;
}

function logsDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-phase8-logs-"));
  dirs.push(dir);
  return dir;
}

function countNamed(db: SqlExecutor, kind: string, name: string): number {
  return integer(
    rowObject(db.getFirstSync("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = ? AND name = ?", kind, name)),
    "n",
  );
}

function recorder(): { logger: AppLogger; lines: string[] } {
  const lines: string[] = [];
  const write =
    (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      lines.push(`${level} ${event} ${requestId} ${module} ${JSON.stringify(fields ?? {})}`);
    };
  return { lines, logger: { info: write("INFO"), warn: write("WARN"), error: write("ERROR") } };
}

function chatRequest(): StreamChatRequest {
  return {
    requestId: "req-limit",
    messages: [{ role: "user", content: "zz-apikey 不应进日志" }],
    gear: "off",
    maxOutputTokens: THINKING_OUTPUT_BUDGET.off,
  };
}

describe("phase 8 release readiness", () => {
  it("stops a rate-limited chat or vision call before any network write", async () => {
    let calls = 0;
    const fetchFn: GatewayFetch = async () => {
      calls += 1;
      throw new Error("不应发网络");
    };
    const gate: AiRateLimiter = {
      allow: () => err(domainError(REASON.rateLimited, "AI 调用过于频繁或已达今日保护上限，请稍后再试，并建议在服务商后台设置费用上限。")),
    };
    const { logger, lines } = recorder();
    const gateway = createOpenAiGateway({
      chat: { baseUrl: "https://example.invalid/v1", model: "chat", apiKey: "zz-apikey" },
      vision: { baseUrl: "https://example.invalid/v1", model: "vision", apiKey: "zz-apikey" },
      logger,
      fetchFn,
      rateGate: gate,
    });
    const chat = await gateway.streamChat(chatRequest());
    const vision = await gateway.extractVision({
      requestId: "req-vision-limit",
      schema: "personal",
      image: { mimeType: "image/jpeg", base64: "aaaa" },
    });
    expect(calls).toBe(0);
    expect(chat.ok).toBe(false);
    expect(vision.ok).toBe(false);
    if (!chat.ok) {
      expect(chat.error.reasonCode).toBe("rate_limited");
    }
    const joined = lines.join("\n");
    expect(joined).toContain("ai_request_rate_limited");
    expect(joined).toContain("req-limit");
    expect(joined).toContain("req-vision-limit");
    expect(joined).toContain("rate_limited");
    expect(joined).not.toContain("zz-apikey");
    expect(joined).not.toContain("不应进日志");
  });

  it("migrates through v2 to v3, rolls back empty reminder schema without dropping ledger rows", () => {
    const db = fileDb();
    expect(readUserVersion(db)).toBe(0);
    migrate(db, MIGRATIONS.filter((step) => step.version === 1));
    expect(readUserVersion(db)).toBe(1);
    db.runSync(
      `INSERT INTO workspaces (id, type, name, base_currency, theme_key, default_account_id, created_at, archived_at)
       VALUES (?, 'personal', 'kept', 'CNY', NULL, NULL, '2026-12-25T00:00:00.000Z', NULL)`,
      "ws-keep",
    );
    db.runSync(
      `INSERT INTO audit_logs (id, workspace_id, request_id, event, reason_code, created_at)
       VALUES ('aud-keep', 'ws-keep', 'req-keep', 'entry_saved', NULL, '2026-12-25T00:00:00.000Z')`,
    );
    migrate(db, MIGRATIONS.filter(step => step.version <= 2));
    expect(readUserVersion(db)).toBe(2);
    expect(countNamed(db, "index", "journal_lines_entry_direction")).toBe(1);
    expect(countNamed(db, "trigger", "audit_logs_block_delete")).toBe(1);
    expect(countNamed(db, "trigger", "audit_logs_block_update")).toBe(1);
    migrate(db);
    expect(readUserVersion(db)).toBe(DB_SCHEMA_VERSION);
    expect(countNamed(db, "table", "local_reminders")).toBe(1);
    rollbackMigration(db, 2);
    expect(readUserVersion(db)).toBe(2);
    expect(countNamed(db, "table", "local_reminders")).toBe(0);
    rollbackMigration(db, 1);
    expect(readUserVersion(db)).toBe(1);
    expect(countNamed(db, "index", "journal_lines_entry_direction")).toBe(0);
    expect(countNamed(db, "trigger", "audit_logs_block_delete")).toBe(0);
    expect(countNamed(db, "trigger", "audit_logs_block_update")).toBe(0);
    expect(text(rowObject(db.getFirstSync("SELECT name FROM workspaces WHERE id = ?", "ws-keep")), "name")).toBe("kept");
    expect(integer(rowObject(db.getFirstSync("SELECT COUNT(*) AS n FROM audit_logs")), "n")).toBe(1);
    expect(() => rollbackMigration(db, 0)).toThrow(/没有 down/);
    migrate(db);
    expect(readUserVersion(db)).toBe(DB_SCHEMA_VERSION);
    expect(countNamed(db, "index", "journal_lines_entry_direction")).toBe(1);
    expect(text(rowObject(db.getFirstSync("SELECT name FROM workspaces WHERE id = ?", "ws-keep")), "name")).toBe("kept");
    expect(integer(rowObject(db.getFirstSync("SELECT COUNT(*) AS n FROM audit_logs")), "n")).toBe(1);
  });

  it("writes the current app version on each log line and still drops secrets", async () => {
    const dir = logsDir();
    const logger = new RollingFileLogger({ fs: nodeFileSystem(), logsDir: dir, now: () => new Date("2026-12-25T08:00:00.000Z") });
    logger.info("saved", "req-ver", "mobile.logs", { apiKey: "zz-apikey", content: "回复正文不应落盘", note: "可见" });
    logger.info("saved", "req-own", "mobile.logs", { version: "9.9.9", note: "自带版本" });
    await logger.flush();
    const text = await logger.exportMergedLogs("req-ver");
    expect(text).toContain("req-ver");
    expect(text).toContain(`version=${APP_VERSION}`);
    expect(text).toContain("note=可见");
    expect(text).toContain("version=9.9.9");
    expect(text).not.toContain("zz-apikey");
    expect(text).not.toContain("回复正文不应落盘");
    const own = text.split("\n").find((line) => line.includes("req-own"));
    expect(own).toContain("version=9.9.9");
    expect(own).not.toContain(APP_VERSION);
  });

  it("records a sanitized js_unhandled_error that can be found by request id", async () => {
    const dir = logsDir();
    const logger = new RollingFileLogger({ fs: nodeFileSystem(), logsDir: dir, now: () => new Date("2026-12-25T09:00:00.000Z") });
    let handler: (error: unknown, isFatal?: boolean) => void = () => undefined;
    let forwarded = 0;
    const host: ErrorHost = {
      ErrorUtils: {
        getGlobalHandler: () => () => {
          forwarded += 1;
        },
        setGlobalHandler: (next) => {
          handler = next;
        },
      },
    };
    const uninstall = installGlobalErrorCapture({
      logger,
      platform: "android",
      appVersion: "1.0.0",
      makeRequestId: () => "err-phase8",
      host,
    });
    handler(new Error("zz-apikey amt-4242"), true);
    expect(forwarded).toBe(1);
    uninstall();
    await logger.flush();
    const text = await logger.exportMergedLogs("err-phase8");
    expect(text).toContain("js_unhandled_error");
    expect(text).toContain("err-phase8");
    expect(text).toContain("version=1.0.0");
    expect(text).toContain("platform=android");
    expect(text).toContain("error_code=Error");
    expect(text).toContain("fatal=true");
    expect(text).toContain("2026-12-25T09:00:00.000Z | ERROR | js_unhandled_error | err-phase8 | mobile.app | version=1.0.0 platform=android error_code=Error fatal=true");
    expect(text).not.toContain("zz-apikey");
    expect(text).not.toContain("amt-4242");
  });

  it("keeps unhandledrejection bound to its host and stops writing after uninstall", async () => {
    const dir = logsDir();
    const logger = new RollingFileLogger({ fs: nodeFileSystem(), logsDir: dir, now: () => new Date("2026-12-25T09:05:00.000Z") });
    const listeners = new Set<(event: { reason?: unknown }) => void>();
    let handler: (error: unknown, isFatal?: boolean) => void = () => undefined;
    const host: ErrorHost = {
      ErrorUtils: {
        getGlobalHandler: () => undefined,
        setGlobalHandler: (next) => {
          handler = next;
        },
      },
      addEventListener(type, listener) {
        if (this !== host) {
          throw new TypeError("Illegal invocation");
        }
        if (type === "unhandledrejection") {
          listeners.add(listener);
        }
      },
      removeEventListener(type, listener) {
        if (this !== host) {
          throw new TypeError("Illegal invocation");
        }
        listeners.delete(listener);
      },
    };
    const uninstall = installGlobalErrorCapture({
      logger,
      platform: "android",
      appVersion: "1.0.0",
      makeRequestId: () => "err-reject",
      host,
    });
    for (const listener of listeners) {
      listener({ reason: new Error("zz-secret") });
    }
    handler(new Error("zz-secret"), false);
    uninstall();
    for (const listener of listeners) {
      listener({ reason: new Error("zz-secret-after") });
    }
    handler(new Error("zz-secret-after"), true);
    await logger.flush();
    const text = await logger.exportMergedLogs("err-reject");
    expect(text.split("js_unhandled_rejection").length - 1).toBe(1);
    expect(text.split("js_unhandled_error").length - 1).toBe(1);
    expect(text).toContain("2026-12-25T09:05:00.000Z | ERROR | js_unhandled_rejection | err-reject | mobile.app | version=1.0.0 platform=android error_code=Error");
    expect(text).not.toContain("zz-secret");
  });

  it("records a Hermes promise rejection without the rejection text", async () => {
    const dir = logsDir();
    const logger = new RollingFileLogger({ fs: nodeFileSystem(), logsDir: dir, now: () => new Date("2026-12-25T09:06:00.000Z") });
    let onUnhandled: ((id: number, error: unknown) => void) | undefined;
    const internal = {
      enablePromiseRejectionTracker(options: { allRejections: boolean; onUnhandled?: (id: number, error: unknown) => void }) {
        if (this !== internal) {
          throw new TypeError("Illegal invocation");
        }
        onUnhandled = options.allRejections ? options.onUnhandled : undefined;
      },
    };
    const uninstall = installGlobalErrorCapture({
      logger,
      platform: "android",
      appVersion: "1.0.0",
      makeRequestId: () => "err-hermes",
      host: { HermesInternal: internal },
    });
    onUnhandled?.(7, new Error("zz-secret"));
    uninstall();
    onUnhandled?.(8, new Error("zz-secret-after"));
    await logger.flush();
    const text = await logger.exportMergedLogs("err-hermes");
    expect(text.split("js_unhandled_rejection").length - 1).toBe(1);
    expect(text).toContain("2026-12-25T09:06:00.000Z | ERROR | js_unhandled_rejection | err-hermes | mobile.app | version=1.0.0 platform=android error_code=Error");
    expect(text).not.toContain("zz-secret");
  });

  it("shares a rate gate across a new gateway and still lets a probe through", async () => {
    let calls = 0;
    const fetchFn: GatewayFetch = async (_url, init) => {
      calls += 1;
      const streaming = init.body.includes('"stream":true');
      return new Response(streaming ? "no" : "ok", { status: streaming ? 500 : 200 });
    };
    const now = (): number => Date.parse("2026-12-25T10:00:00.000Z");
    const rateGate = createAiRateLimiter({ now, maxPerMinute: 1, maxPerDay: 1 });
    const { logger, lines } = recorder();
    const options = {
      chat: { baseUrl: "https://example.invalid/v1", model: "chat", apiKey: "zz-apikey" },
      vision: { baseUrl: "https://example.invalid/v1", model: "vision", apiKey: "zz-apikey" },
      logger,
      fetchFn,
      now,
      rateGate,
    };
    const first = createOpenAiGateway(options);
    const opened = await first.streamChat({ ...chatRequest(), requestId: "req-open" });
    expect(opened.ok).toBe(false);
    const second = createOpenAiGateway(options);
    const blocked = await second.streamChat({ ...chatRequest(), requestId: "req-again" });
    expect(calls).toBe(1);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.reasonCode).toBe("rate_limited");
    }
    const probed = await second.testModelConnection({
      requestId: "req-probe",
      role: "chat",
      baseUrl: "https://example.invalid/v1",
      model: "chat",
      apiKey: "zz-apikey",
    });
    expect(calls).toBe(2);
    expect(probed.ok).toBe(true);
    const joined = lines.join("\n");
    expect(joined).toContain("ai_request_rate_limited");
    expect(joined).toContain("req-again");
    expect(joined).not.toContain("zz-apikey");
  });

  it("keeps the latest notification URL through Android task recreation", () => {
    const activity = source("android/app/src/main/java/io/github/wisdomkm/flowbook/MainActivity.kt");
    expect(activity).toContain("override fun onNewIntent(intent: Intent)");
    expect(activity).toContain("setIntent(intent)\n    super.onNewIntent(intent)");
    const app = source("App.tsx");
    expect(app.indexOf('Linking.addEventListener("url"')).toBeLessThan(app.indexOf("Linking.getInitialURL()"));
  });

  it("keeps Android IME padding in the activity and out of the JS keyboard pad", () => {
    const activity = source("android/app/src/main/java/io/github/wisdomkm/flowbook/MainActivity.kt");
    expect(activity).toContain("WindowInsetsCompat.Type.ime()");
    expect(activity).toContain("setOnApplyWindowInsetsListener");
    expect(activity).toContain("requestApplyInsets");
    const safe = source("src/ui/components/KeyboardSafeView.tsx");
    expect(safe).not.toContain("endCoordinates");
    expect(safe).toContain('behavior="padding"');
    const sheet = source("src/ui/components/FlowBottomSheet.tsx");
    const guard = sheet.indexOf('Platform.OS !== "ios"');
    const height = sheet.indexOf("endCoordinates.height");
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(height).toBeGreaterThan(guard);
    const home = source("src/ui/screens/AiHomeScreen.tsx");
    expect(home).toContain('returnKeyType="send"');
    expect(home).toContain("onSubmitEditing");
    expect(home).toContain('keyboardDismissMode="on-drag"');
    expect(home).not.toContain("multiline");
    expect(source("App.tsx")).not.toContain("./src/adapters/");
    const graph = source("src/composition/appGraph.ts");
    expect(graph.match(/createAiRateLimiter\(/g)).toHaveLength(1);
    const repo = path.resolve(here, "..", "..", "..");
    const versionSource = readFileSync(path.join(repo, "packages/core/src/version.ts"), "utf8");
    const declared = Number(/export const DB_SCHEMA_VERSION = (\d+);/.exec(versionSource)?.[1]);
    expect(declared).toBe(DB_SCHEMA_VERSION);
    expect(declared).toBe(Math.max(...MIGRATIONS.map((step) => step.version)));
    const checker = readFileSync(path.join(repo, "scripts/check-release.mjs"), "utf8");
    expect(checker).toContain("DB_SCHEMA_VERSION");
    expect(checker).toContain("versionCode");
    expect(checker).toContain("package-ecosystem: npm");
    expect(checker).toContain("package-ecosystem: github-actions");
    expect(checker).toContain("^## \\\\");
  });
});
