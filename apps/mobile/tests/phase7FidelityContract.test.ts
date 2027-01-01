import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  err,
  ok,
  domainError,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type LogFields,
  type SecretStorePort,
  type StreamChatRequest,
  type StreamChatResult,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { RollingFileLogger } from "../src/adapters/logging/rollingFileLogger";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController, type AppControllerDeps } from "../src/composition/appController";
import { storedTurns } from "../src/composition/chatThread";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { moneyTextAlign, moneyTextFontSize } from "../src/ui/tokens/moneyFormat";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const GREETING = "你好，我在。直接说你要查的账。";
const here = path.dirname(fileURLToPath(import.meta.url));

interface Env {
  readonly dir: string;
  readonly controller: AppController;
  readonly live: { store: SqliteLedgerStore; db: SqlExecutor };
  readonly sawUserBeforeReply: boolean[];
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

function reply(text: string): StreamChatResult {
  return {
    text,
    finishReason: "stop",
    reasoningChars: 0,
    outChars: text.length,
    inChars: 12,
    durationMs: 4,
    httpStatus: 200,
    model: "chat-fixture",
    gear: "low",
    truncated: false,
  };
}

function openEnv(): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-p7-"));
  const dbPath = path.join(dir, "ledger.db");
  const filesRoot = path.join(dir, "files");
  const fs = nodeFileSystem();
  const db = openNodeSqlExecutor(dbPath);
  const live = { store: openSqliteLedgerStore(db), db };
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const sawUserBeforeReply: boolean[] = [];
  const holder: { controller: AppController | null } = { controller: null };
  let seq = 0;
  const gateway: AiGatewayPort = {
    async streamChat(_request: StreamChatRequest) {
      const messages = holder.controller?.messages() ?? [];
      sawUserBeforeReply.push(messages.some((message) => message.role === "user" && message.text === "你好"));
      return ok(reply(GREETING));
    },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "network")); },
  };
  const deps: AppControllerDeps = {
    store: live.store,
    logger: logging(fs, path.join(dir, "logs")),
    gateway,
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
  holder.controller = controller;
  const env = { dir, controller, live, sawUserBeforeReply };
  opened.push(env);
  return env;
}

function source(rel: string): string {
  return readFileSync(path.join(here, "..", rel), "utf8");
}

afterEach(() => {
  for (const env of opened) {
    env.live.store.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 7 fidelity", () => {
  it("shows a real reply for a plain greeting and drops blank assistant history", async () => {
    const env = openEnv();
    mustOk(env.controller.completeColdStart({ personalName: "个人日常", baseCurrency: "CNY", companyName: "公司日常", presetCodes: ["wechat-balance"] }));
    const sent = await env.controller.sendMessage("你好");
    expect("ok" in sent && sent.ok === false).toBe(false);
    if ("text" in sent) {
      expect(sent.text).toBe(GREETING);
      expect(sent.text.trim().length).toBeGreaterThan(0);
    }
    const texts = env.controller.messages().map((message) => message.text);
    expect(texts).toContain("你好");
    expect(texts).toContain(GREETING);
    expect(texts).not.toContain("");
    expect(env.sawUserBeforeReply).toEqual([true]);
    const history = storedTurns(
      [
        { role: "assistant", text: "   " },
        { role: "user", text: "你好" },
        { role: "assistant", text: "" },
        { role: "assistant", text: GREETING },
      ],
      () => "turn",
    );
    expect(history.map((turn) => turn.text)).toEqual(["你好", GREETING]);
  });

  it("keeps money left alignment and the shared switch and segment exports", () => {
    expect(moneyTextAlign("body", "left")).toBe("left");
    expect(moneyTextAlign("hero")).toBe("center");
    expect(moneyTextAlign("section")).toBe("right");
    expect(moneyTextAlign("metric", "left")).toBe("left");
    expect(moneyTextFontSize("hero")).toBe(36);
    expect(moneyTextFontSize("metric")).toBe(20);
    expect(moneyTextFontSize("body")).toBe(16);
    const money = source("src/ui/components/MoneyText.tsx");
    const toggle = source("src/ui/components/FlowSwitch.tsx");
    const segment = source("src/ui/components/SegmentedControl.tsx");
    const picker = source("src/ui/screens/BankAccountPickerScreen.tsx");
    expect(money).toContain("moneyTextAlign");
    expect(money).toContain("align?:");
    expect(toggle).toContain("export function FlowSwitch");
    expect(toggle).toContain("thumbColor={theme.onPrimary}");
    expect(toggle).toContain("false: theme.border, true: theme.primary");
    expect(segment).toContain("export function SegmentedControl");
    expect(segment).toContain("theme.surfaceSubtle");
    expect(picker).not.toContain("应收");
    expect(picker).toContain("借出");
    expect(picker).toContain("FlowSwitch");
    expect(money).not.toContain("fontSizeOverride");
  });

  it("keeps day totals, asset marks, the dock, and edge-to-edge in source", () => {
    const stream = source("src/ui/screens/LedgerStreamScreen.tsx");
    const assets = source("src/ui/screens/AssetsOverviewScreen.tsx");
    const dock = source("src/ui/components/FlowTabBar.tsx");
    const shell = source("src/ui/screens/FlowShell.tsx");
    const drawer = source("src/ui/screens/SidebarDrawer.tsx");
    const picker = source("src/ui/screens/BankAccountPickerScreen.tsx");
    const home = source("src/ui/screens/AiHomeScreen.tsx");
    const activity = source("android/app/src/main/java/io/github/wisdomkm/flowbook/MainActivity.kt");
    const styles = source("android/app/src/main/res/values/styles.xml");
    expect(stream).not.toContain("function dayTotals");
    expect(stream).not.toContain("-0.00");
    expect(stream).toContain("day.expenseMinor");
    expect(stream).toContain("day.incomeMinor");
    expect(stream).toContain("formatNumberOnly(expenseMinor");
    expect(stream).toContain("row.flowSign");
    expect(stream).toContain("minHeight: MIN_TOUCH_TARGET");
    expect(assets).not.toContain("function plainTotal");
    expect(assets).not.toContain("function accountHint(tail");
    expect(assets).toContain("formatNumberOnly(props.group.totalMinor");
    expect(assets).toContain("fontVariant: tabularNums");
    expect(source("src/ui/tokens/currencyPalette.ts")).toContain('CNY: { bg: "#C93B2B", ink: "#FFFFFF", glyph: "¥", zh: "人民币" }');
    expect(assets).toContain("hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}");
    expect(assets).toContain("iconHit");
    expect(dock).not.toContain("Keyboard.addListener");
    expect(dock).toContain("size={24}");
    expect(dock).toContain("height: insets.bottom");
    expect(dock).toContain("backgroundColor: theme.chrome ?? chatSurface.white");
    expect(activity).toContain("WindowCompat.setDecorFitsSystemWindows(window, false)");
    expect(activity).toContain("isNavigationBarContrastEnforced = false");
    expect(styles).toContain('android:enforceNavigationBarContrast');
    expect(shell.match(/edges=\{\["top", "left", "right", "bottom"\]\}/g)?.length).toBe(5);
    expect(shell).toContain('edges={["top", "left", "right"]}');
    expect(shell).toMatch(/edges=.{0,66}bottom.{0,160}\r?\n\s*<ReminderEditor/);
    expect(drawer).toContain("paddingTop: insets.top");
    expect(drawer).toContain("paddingBottom: insets.bottom");
    expect(picker).toContain("账户币种");
    expect(picker).toContain("资产分层");
    expect(picker).toContain("minHeight: MIN_TOUCH_TARGET");
    expect(home).toContain(".catch(");
    expect(home).toContain(".finally(");
    expect(home).toContain("unpackAssistantReply");
    expect(source("src/ui/screens/FinanceHubPersonalScreen.tsx")).toContain('size="metric"');
    expect(source("src/ui/screens/FinanceHubCompanyScreen.tsx")).toContain('size="metric"');
  });

  it("keeps the open gate flush, aligns the calendar, and can save a gold valuation account", async () => {
    const gate = source("src/ui/screens/BiometricGate.tsx");
    const calendar = source("src/ui/components/CalendarGrid.tsx");
    const bubble = source("src/ui/components/AiBubble.tsx");
    const drawer = source("src/ui/screens/SidebarDrawer.tsx");
    expect(gate).toContain("styles.open");
    expect(gate).toContain("noticeWrap");
    expect(gate).not.toContain("styles.fill, { backgroundColor: theme.canvas }]}>\n      {props.children}");
    expect(calendar).toContain("weekdayCell");
    expect(calendar).not.toContain("minWidth: MIN_TOUCH_TARGET");
    expect(bubble).toContain("流记助手");
    expect(bubble).toContain("已思考");
    expect(bubble).toContain("borderRadius: 16");
    expect(bubble).not.toContain("borderBottomRightRadius: 6");
    expect(drawer).toContain("marginBottom: 8");
    const env = openEnv();
    mustOk(env.controller.completeColdStart({ personalName: "个人日常", baseCurrency: "CNY", companyName: null, presetCodes: [] }));
    const saved = env.controller.createAccountFromPicker({
      name: "黄金",
      last4: "",
      currency: "CNY",
      groupKind: "valuation",
      openingBalanceText: "50000.00",
      includeInNetWorth: true,
      presetCode: "gold",
    });
    mustOk(saved);
    const assets = await env.controller.assets();
    expect(assets.ok).toBe(true);
    if (assets.ok) {
      const gold = assets.groups.flatMap((group) => group.accounts).find((account) => account.bankPresetCode === "gold");
      expect(gold?.name).toBe("黄金");
      expect(gold?.groupKind).toBe("valuation");
    }
  });
});
