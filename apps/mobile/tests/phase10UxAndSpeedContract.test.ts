import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  LogLine,
  REASON,
  domainError,
  err,
  ok,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type DomainError,
  type FxRateQuery,
  type LogFields,
  type Result,
  type StreamChatRequest,
} from "@flowbook/core";
import { createFxRateService, type FxCacheStore } from "../src/adapters/fx/fxRateService";
import type { AccountDraft, FxRateRecord } from "../src/adapters/sqlite/sqliteCatalog";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { cachedRatesFor, refreshRatesInBackground } from "../src/composition/assetRead";
import { sendAssistantMessage } from "../src/composition/chatThread";
import { createChatSelection } from "../src/composition/chatHistory";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NOW = "2026-12-26T08:00:00.000Z";
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

function source(rel: string): string {
  return readFileSync(path.join(HERE, "..", rel), "utf8");
}

function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) {
    throw new Error(result.error.reasonCode);
  }
  return result.value;
}

function logger(): AppLogger {
  const write = (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      LogLine.format({ timestamp: NOW, level, event, requestId, module, fields });
    };
  return { info: write("INFO"), warn: write("WARN"), error: write("ERROR") };
}

function openBook(): { store: SqliteLedgerStore; actor: ActorContext } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-p10-"));
  const store = openSqliteLedgerStore(openNodeSqlExecutor(path.join(dir, "ledger.db")));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p"] };
  must(store.createWorkspace(actor, {
    id: "ws-p",
    type: "personal",
    name: "个人",
    baseCurrency: "CNY",
    themeKey: null,
    defaultAccountId: null,
    createdAt: NOW,
    archivedAt: null,
  }));
  return { store, actor };
}

function account(id: string, currency: "CNY" | "USD"): AccountDraft {
  return {
    id,
    workspaceId: "ws-p",
    name: id,
    groupKind: "liquid",
    currency,
    includeInNetWorth: true,
    openingBalanceMinor: 100,
    openingRateE6: currency === "USD" ? 7_200_000 : 1_000_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    subtype: null,
    bankPresetCode: null,
    cardLast4: null,
    creditLimitMinor: null,
  };
}

function quoteQuery(): FxRateQuery {
  return {
    requestId: "req-fx",
    workspaceId: "ws-p",
    baseCurrency: "USD",
    quoteCurrency: "CNY",
    rateDate: "2026-12-26",
  };
}

function memoryFx(): FxCacheStore & { readonly saved: FxRateRecord[] } {
  const saved: FxRateRecord[] = [];
  return {
    saved,
    findFxRate: () => ok(null),
    saveFxRate(_actor, rate) {
      saved.push(rate);
      return ok(rate);
    },
  };
}

function gateway(onChat: () => void): AiGatewayPort {
  return {
    async streamChat(request: StreamChatRequest) {
      onChat();
      return ok({
        text: JSON.stringify({ say: "已看过", draftCards: [] }),
        finishReason: "stop",
        reasoningChars: 0,
        outChars: 3,
        inChars: 1,
        durationMs: 1,
        httpStatus: 200,
        model: "fixture",
        gear: request.gear,
        truncated: false,
      });
    },
    async extractVision() {
      return err(domainError(REASON.visionRejected, "不用"));
    },
    async testModelConnection() {
      return err(domainError(REASON.gatewayFailed, "network"));
    },
  };
}

afterEach(() => {
  for (const item of opened) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 10 speed, scroll, dock, and range", () => {
  it("sends the assistant turn without waiting out a 10s fx hang", async () => {
    const { store, actor } = openBook();
    must(store.createAccount(actor, account("cash", "CNY")));
    must(store.createAccount(actor, account("usd", "USD")));
    let fxCalls = 0;
    let gatewayCalls = 0;
    let entry = 0;
    let release: (() => void) | undefined;
    const started = Date.now();
    const raced = await Promise.race([
      sendAssistantMessage({
        deps: {
          store,
          logger: logger(),
          gateway: gateway(() => {
            gatewayCalls += 1;
          }),
          fx: {
            async getRate() {
              fxCalls += 1;
              return new Promise((resolve) => {
                const timer = setTimeout(() => resolve(ok({
                  baseCurrency: "USD",
                  quoteCurrency: "CNY",
                  rateDate: "2026-12-26",
                  rateE6: 7_200_000,
                  isFallback: true,
                  source: "fallback",
                })), 10_000);
                release = () => {
                  clearTimeout(timer);
                  resolve(ok({
                    baseCurrency: "USD",
                    quoteCurrency: "CNY",
                    rateDate: "2026-12-26",
                    rateE6: 7_200_000,
                    isFallback: true,
                    source: "fallback",
                  }));
                };
              });
            },
          },
          chat: createChatWorkspaceStore(),
          actor,
          now: () => NOW,
          requestId: () => "req-speed",
          entryId: () => `ent-${entry += 1}`,
        },
        workspace: must(store.getWorkspace(actor, "ws-p")),
        threads: new Map(),
        suggestions: new Map(),
        calendar: { year: 2026, month: 12, filter: "all" },
        hidden: false,
        text: "请汇总本月支出",
        selection: createChatSelection(),
      }).then((value) => ({ kind: "done" as const, value })),
      new Promise<{ kind: "timeout" }>((resolve) => setTimeout(() => resolve({ kind: "timeout" }), 800)),
    ]).finally(() => release?.());
    expect(raced.kind).toBe("done");
    expect(gatewayCalls).toBeGreaterThan(0);
    expect(fxCalls).toBeGreaterThan(0);
    expect(Date.now() - started).toBeLessThan(1_500);
    const thread = source("src/composition/chatThread.ts");
    expect(thread).toContain("cachedRatesFor");
    expect(thread).toContain("refreshRatesInBackground");
    expect(thread).not.toContain("await liveRatesFor");
  });

  it("keeps fallback quotes out of sqlite and cools repeated failures", async () => {
    const cold = memoryFx();
    const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p"] };
    let fetches = 0;
    const cooled = createFxRateService({
      store: cold,
      actor,
      logger: logger(),
      failureCooldownMs: 300_000,
      fetchFn: async () => {
        fetches += 1;
        throw new Error("offline");
      },
    });
    const first = await cooled.getRate(quoteQuery());
    const second = await cooled.getRate(quoteQuery());
    expect(fetches).toBe(1);
    expect(first.ok && first.value.isFallback && second.ok && second.value.isFallback).toBe(true);
    expect(cold.saved).toHaveLength(0);
    let openFetches = 0;
    const open = createFxRateService({
      store: memoryFx(),
      actor,
      logger: logger(),
      fetchFn: async () => {
        openFetches += 1;
        throw new Error("offline");
      },
    });
    await open.getRate(quoteQuery());
    await open.getRate(quoteQuery());
    expect(openFetches).toBe(2);
    const hung = memoryFx();
    let aborted = false;
    const service = createFxRateService({
      store: hung,
      actor,
      logger: logger(),
      fetchFn: (_url, signal) => new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("aborted"));
        });
      }),
    });
    const started = Date.now();
    const result = await service.getRate(quoteQuery());
    expect(aborted).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(3_000);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(result.ok && result.value.isFallback).toBe(true);
    expect(hung.saved).toHaveLength(0);
    expect(source("src/adapters/fx/fxRateService.ts")).toContain("FX_TIMEOUT_MS = 3_500");
    expect(source("src/adapters/fx/fxRateService.ts")).toContain("new AbortController()");
    expect(source("src/composition/appGraph.ts")).toContain("failureCooldownMs: 300_000");
    expect(source("src/composition/appGraph.ts")).toContain("fetchFn: (url, signal) => globalThis.fetch(url, signal === undefined ? undefined : { signal }),");
  });

  it("uses the newest non-fallback sqlite rate before a background refresh", async () => {
    const { store, actor } = openBook();
    must(store.createAccount(actor, account("usd", "USD")));
    must(store.saveFxRate(actor, {
      workspaceId: "ws-p", baseCurrency: "USD", quoteCurrency: "CNY", rateDate: "2026-11-01", rateE6: 7_000_000, source: "public",
    }));
    must(store.saveFxRate(actor, {
      workspaceId: "ws-p", baseCurrency: "USD", quoteCurrency: "CNY", rateDate: "2026-12-20", rateE6: 1, source: "fallback",
    }));
    must(store.saveFxRate(actor, {
      workspaceId: "ws-p", baseCurrency: "USD", quoteCurrency: "CNY", rateDate: "2026-12-01", rateE6: 7_100_000, source: "public",
    }));
    expect(must(store.findLatestFxRate(actor, "ws-p", "USD", "CNY"))?.rateE6).toBe(7_100_000);
    let fetches = 0;
    const deps = {
      store,
      logger: logger(),
      gateway: null,
      fx: { async getRate() { fetches += 1; return ok({ baseCurrency: "USD" as const, quoteCurrency: "CNY" as const, rateDate: "2026-12-26", rateE6: 7_300_000, isFallback: false, source: "public" as const }); } },
      chat: createChatWorkspaceStore(),
      actor,
      now: () => NOW,
      requestId: () => "req-cache",
      entryId: () => "ent-cache",
    };
    const workspace = must(store.getWorkspace(actor, "ws-p"));
    expect(cachedRatesFor(deps, workspace)?.USD).toBe(7_100_000);
    refreshRatesInBackground(deps, workspace);
    expect(fetches).toBe(1);
    expect(must(store.findFxRate(actor, "ws-p", "USD", "CNY", "2026-12-26"))).toBeNull();
    const warnings: Array<{ event: string; requestId: string; line: string }> = [];
    const failing = {
      ...deps,
      requestId: () => "req-bg",
      fx: { async getRate() { throw new Error("boom secret 7.30"); } },
      logger: {
        info: logger().info,
        error: logger().error,
        warn: (event: string, requestId: string, module: string, fields?: LogFields) => {
          warnings.push({ event, requestId, line: LogLine.format({ timestamp: NOW, level: "WARN", event, requestId, module, fields }) });
        },
      },
    };
    refreshRatesInBackground(failing, workspace);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(warnings).toEqual([expect.objectContaining({ event: "fx_rate_fallback", requestId: "req-bg" })]);
    expect(warnings[0]?.line).toContain("| req-bg |");
    expect(warnings[0]?.line).not.toContain("boom");
    expect(warnings[0]?.line).not.toContain("7.30");
    expect(source("src/composition/assetRead.ts")).not.toContain(".catch(() => {})");
  });

  it("locks the scroll guard, rounded dock, and custom range sheet", () => {
    const home = source("src/ui/screens/AiHomeScreen.tsx");
    expect(home).toContain("<ScrollView");
    expect(home).not.toContain("FlatList");
    expect(home).toContain("userDraggingRef");
    expect(home).toContain("if (userDraggingRef.current)");
    expect(home).toContain("onContentSizeChange");
    expect(home).toContain("onMomentumScrollBegin");
    expect(home).toContain("syncAway(event.nativeEvent);\n          userDraggingRef.current = false;");
    expect(home).not.toContain("scrollMetricsRef");
    expect(home).not.toContain("velocity");
    expect(home).toContain("if (!awayFromTail.current && !userDraggingRef.current) {\n        stick();");
    expect(home).toContain("scrollToEnd({ animated: false })");
    expect(home).toContain("height: 24");
    const dock = source("src/ui/components/FlowTabBar.tsx");
    expect(dock).not.toContain("capsule");
    expect(dock).toContain("color={active ? (theme.dockActive ?? theme.primary) : chatSurface.muted}");
    expect(dock).toContain('accessibilityRole="tab"');
    expect(dock).toContain('accessibilityState={{ selected: active }}');
    const sheet = source("src/ui/components/CustomRangeSheet.tsx");
    const personal = source("src/ui/screens/FinanceHubPersonalScreen.tsx");
    expect(sheet).toContain("月份选择");
    expect(sheet).toContain("自定义时间");
    expect(sheet).toContain("确定");
    expect(sheet).toContain("MIN_TOUCH_TARGET");
    expect(personal).toContain("MIN_TOUCH_TARGET");
    expect(sheet).toContain("monthRangeSelection");
    expect(sheet).toContain("tryNormalizeCustomRange");
    expect(sheet).toContain("<ScrollView");
    expect(sheet).not.toContain("catch { return; }");
    expect(personal).toContain('id: "custom_range"');
    expect(personal).toContain("自定义");
  });
});
