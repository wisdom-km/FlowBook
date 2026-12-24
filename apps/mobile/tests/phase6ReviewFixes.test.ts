import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  domainError,
  err,
  isForbiddenArchivePath,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type LogFields,
  type SecretStorePort,
  type StreamChatRequest,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { RollingFileLogger } from "../src/adapters/logging/rollingFileLogger";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";
import { readSessions } from "../src/adapters/storage/sidecarJson";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController, type AppControllerDeps } from "../src/composition/appController";
import { chatSessionPath } from "../src/composition/chatHistory";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { currencyTotalsOf } from "../src/ui/model/assetView";
import { formatDisplayMoney, formatNumberOnly, formatSignedNumber } from "../src/ui/tokens/moneyFormat";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const FAIL_TEXT = "模型没有回应";

interface Env {
  readonly dir: string;
  readonly fs: FileSystemPort;
  readonly filesRoot: string;
  readonly actor: ActorContext;
  readonly deps: AppControllerDeps;
  readonly controller: AppController;
  readonly captured: string[];
  readonly live: { store: SqliteLedgerStore; db: SqlExecutor };
}

const opened: Env[] = [];

function mustOk<T extends { ok: boolean }>(value: T): asserts value is T & { ok: true } {
  if (!value.ok) {
    throw new Error("message" in value && typeof value.message === "string" ? value.message : "失败");
  }
}

function logging(fs: FileSystemPort, logsDir: string): AppLogger {
  const file = new RollingFileLogger({ fs, logsDir, now: () => new Date(NOW) });
  const call = (level: "info" | "warn" | "error") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      file[level](event, requestId, module, fields);
    };
  return { info: call("info"), warn: call("warn"), error: call("error") };
}

function secrets(): SecretStorePort {
  const map = new Map<string, string>();
  return {
    async getSecret(key) { return map.get(key) ?? null; },
    async setSecret(key, value) { map.set(key, value); },
    async deleteSecret(key) { map.delete(key); },
  };
}

function openEnv(capture: boolean): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-p6r-"));
  const dbPath = path.join(dir, "ledger.db");
  const filesRoot = path.join(dir, "files");
  const fs = nodeFileSystem();
  const db = openNodeSqlExecutor(dbPath);
  const live = { store: openSqliteLedgerStore(db), db };
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const captured: string[] = [];
  let seq = 0;
  const gateway: AiGatewayPort = {
    async streamChat(request: StreamChatRequest) {
      captured.push(request.messages.map((message) => message.content).join("\n"));
      return err(domainError("gateway_failed", FAIL_TEXT));
    },
    async extractVision() { return err(domainError("gateway_failed", FAIL_TEXT)); },
    async testModelConnection() { return err(domainError("gateway_failed", "network")); },
  };
  const deps: AppControllerDeps = {
    store: live.store,
    logger: logging(fs, path.join(dir, "logs")),
    gateway: capture ? gateway : null,
    fx: null,
    chat: createChatWorkspaceStore(),
    actor,
    now: () => NOW,
    requestId: () => `req_${++seq}`,
    entryId: () => `id_${++seq}`,
    device: {
      fs, db, dbPath, filesRoot, secrets: secrets(), openGateway: () => gateway,
      biometric: { async isAvailable() { return true; }, async authenticate() { return true; } },
      openAt: (target) => {
        const nextDb = openNodeSqlExecutor(target);
        const store = openSqliteLedgerStore(nextDb);
        if (target === dbPath) {
          live.store = store;
          live.db = nextDb;
        }
        return { store, db: nextDb, close: () => store.close() };
      },
    },
  };
  const controller = createAppController(deps);
  const env = { dir, fs, filesRoot, actor, deps, controller, captured, live };
  opened.push(env);
  return env;
}

function boot(capture = false): Env {
  const env = openEnv(capture);
  mustOk(env.controller.completeColdStart({ personalName: "个人日常", baseCurrency: "CNY", companyName: "公司日常", presetCodes: ["wechat-balance"] }));
  return env;
}

afterEach(() => {
  for (const env of opened) {
    env.live.store.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 6 review fixes", () => {
  it("keeps a minus sign on a negative net worth when currency is hidden", () => {
    expect(formatNumberOnly(-50_000, "CNY", false)).toBe("-500.00");
    expect(formatSignedNumber(-50_000, "CNY", false)).toBe("-500.00");
    expect(formatDisplayMoney(-50_000, "CNY", false)).toBe("-500.00 CNY");
    expect(formatDisplayMoney(-72_500, "CNY", false, "neutral")).toBe("-725.00 CNY");
    expect(formatSignedNumber(-72_500, "CNY", false, "neutral")).toBe("-725.00");
    expect(formatDisplayMoney(72_500, "CNY", false, "neutral")).toBe("725.00 CNY");
    expect(formatNumberOnly(-50_000, "CNY", true)).toBe("****");
    expect(formatNumberOnly(50_000, "CNY", false)).toBe("500.00");
  });

  it("subtracts liability balances from each currency total", () => {
    const totals = currencyTotalsOf([
      { currency: "CNY", nativeMinor: 1_000_000, baseEquivalentMinor: 1_000_000, included: true, groupKind: "liquid" },
      { currency: "CNY", nativeMinor: 300_000, baseEquivalentMinor: 300_000, included: true, groupKind: "liability" },
      { currency: "CNY", nativeMinor: 50_000, baseEquivalentMinor: 50_000, included: false, groupKind: "liquid" },
    ], "CNY");
    expect(totals).toHaveLength(1);
    expect(formatNumberOnly(totals[0]?.nativeMinor ?? 0, "CNY", false)).toBe("7,000.00");
    expect(formatNumberOnly(totals[0]?.baseEquivalentMinor ?? 0, "CNY", false)).toBe("7,000.00");
  });

  it("keeps theme and think gear when the biometric lock is toggled", async () => {
    const env = boot();
    mustOk(await env.controller.saveAppearance({
      personalThemeId: "warm_paper",
      companyIndependentTheme: false,
      companyThemeId: "olive_sage",
      thinkGear: "high",
    }));
    mustOk(await env.controller.setBiometricEnabled(true));
    mustOk(await env.controller.setBiometricEnabled(false));
    const look = await env.controller.readAppearance();
    mustOk(look);
    expect(look.personalThemeId).toBe("warm_paper");
    expect(look.companyIndependentTheme).toBe(false);
    expect(look.companyThemeId).toBe("olive_sage");
    expect(look.thinkGear).toBe("high");
    expect(look.biometricLock).toBe(false);
  });

  it("isolates chat selection, drops degraded replies, and blocks session files from backups", async () => {
    const env = boot();
    const other = createAppController({ ...env.deps, chat: createChatWorkspaceStore() });
    await env.controller.sendMessage("好的");
    expect(env.controller.messages().some((message) => message.text === "收到。")).toBe(true);
    const created = await env.controller.createChatSession();
    expect("ok" in created && created.ok === false).toBe(false);
    expect(env.controller.messages()).toHaveLength(0);
    expect(env.controller.selectedChatId()).not.toBeNull();
    expect(other.selectedChatId()).toBeNull();
    await env.controller.sendMessage("好的");
    const selected = env.controller.selectedChatId();
    expect(selected).not.toBeNull();
    const removed = await env.controller.deleteChatSession(selected ?? "");
    mustOk(removed);
    expect(env.controller.messages()).toHaveLength(0);
    expect(env.controller.selectedChatId()).toBeNull();

    const failing = boot(true);
    const workspace = failing.controller.currentWorkspace();
    if (workspace === null) {
      throw new Error("没有账本");
    }
    await failing.controller.sendMessage("午饭");
    await failing.controller.sendMessage("再问一次");
    const quiet: AppLogger = { info() {}, warn() {}, error() {} };
    const stored = await readSessions(failing.fs, chatSessionPath(failing.filesRoot, workspace.id), { logger: quiet, requestId: "req_read" });
    const persisted = stored.sessions.flatMap((session) => session.turns.map((turn) => turn.text));
    expect(persisted.some((text) => text.includes(FAIL_TEXT))).toBe(false);
    expect(persisted).toContain("午饭");
    expect(failing.captured.length).toBeGreaterThanOrEqual(2);
    expect(failing.captured[1] ?? "").not.toContain(FAIL_TEXT);
    expect(failing.captured[1] ?? "").toContain("午饭");
    expect(isForbiddenArchivePath("chats/chat-sessions-ws1.json")).toBe(true);
    expect(isForbiddenArchivePath("chats/sessions.json")).toBe(true);
  });

  it("persists two theme changes and an independent-company switch in a row", async () => {
    const env = boot();
    mustOk(await env.controller.saveAppearance({ personalThemeId: "warm_paper" }));
    mustOk(await env.controller.saveAppearance({ personalThemeId: "sky_blue" }));
    mustOk(await env.controller.saveAppearance({ companyIndependentTheme: false, companyThemeId: "olive_sage" }));
    const look = await env.controller.readAppearance();
    mustOk(look);
    expect(look.personalThemeId).toBe("sky_blue");
    expect(look.companyIndependentTheme).toBe(false);
    expect(look.companyThemeId).toBe("olive_sage");
  });
});
