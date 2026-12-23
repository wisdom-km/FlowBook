import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  FALLBACK_CNY_PER_UNIT_E6,
  LogLine,
  type ActorContext,
  type AppLogger,
  type LogFields,
  type SecretStorePort,
} from "@flowbook/core";
import { createFxRateService } from "../src/adapters/fx/fxRateService";
import { loadAiConfig, saveAiConfig } from "../src/adapters/secrets/aiConfigStore";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-24T00:00:00.000Z";
const DAY = "2026-12-24";
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

function must<T>(result: { ok: true; value: T } | { ok: false; error: { reasonCode: string } }): T {
  if (!result.ok) {
    throw new Error(result.error.reasonCode);
  }
  return result.value;
}

function recorder(): { logger: AppLogger; lines: string[] } {
  const lines: string[] = [];
  const write =
    (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      lines.push(LogLine.format({ timestamp: NOW, level, event, requestId, module, fields }));
    };
  return { lines, logger: { info: write("INFO"), warn: write("WARN"), error: write("ERROR") } };
}

function openBook(): { store: SqliteLedgerStore; actor: ActorContext } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-fx-"));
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

afterEach(() => {
  for (const item of opened) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("fx cache, secret config, and workspace state", () => {
  it("uses today's sqlite rate without a network call", async () => {
    const { store, actor } = openBook();
    must(store.saveFxRate(actor, {
      workspaceId: "ws-p",
      baseCurrency: "USD",
      quoteCurrency: "CNY",
      rateDate: DAY,
      rateE6: 7_100_000,
      source: "public",
    }));
    let calls = 0;
    const service = createFxRateService({
      store,
      actor,
      logger: recorder().logger,
      fetchFn: async () => {
        calls += 1;
        throw new Error("should not fetch");
      },
    });
    const quote = must(await service.getRate({
      requestId: "req-hit",
      workspaceId: "ws-p",
      baseCurrency: "USD",
      quoteCurrency: "CNY",
      rateDate: DAY,
    }));
    expect(quote.rateE6).toBe(7_100_000);
    expect(quote.isFallback).toBe(false);
    expect(calls).toBe(0);
  });

  it("stores a public integer rate_e6 on a cache miss", async () => {
    const { store, actor } = openBook();
    const urls: string[] = [];
    const service = createFxRateService({
      store,
      actor,
      logger: recorder().logger,
      fetchFn: async (url) => {
        urls.push(url);
        return Response.json({ rate_e6: 7_100_000 });
      },
    });
    const quote = must(await service.getRate({
      requestId: "req-miss",
      workspaceId: "ws-p",
      baseCurrency: "USD",
      quoteCurrency: "CNY",
      rateDate: DAY,
    }));
    expect(quote.rateE6).toBe(7_100_000);
    expect(quote.isFallback).toBe(false);
    expect(Number.isSafeInteger(quote.rateE6)).toBe(true);
    expect(urls[0]?.startsWith("https://example.invalid/fx")).toBe(true);
    expect(must(store.findFxRate(actor, "ws-p", "USD", "CNY", DAY))?.rateE6).toBe(7_100_000);
  });

  it("falls back when the network, status, or body is unusable and does not cache the fallback", async () => {
    const cases: Array<{ name: string; fetchFn: () => Promise<Response>; cause: string }> = [
      { name: "offline", fetchFn: () => { throw new Error("offline"); }, cause: "offline" },
      { name: "http", fetchFn: async () => new Response("no", { status: 502 }), cause: "http_status" },
      { name: "body", fetchFn: async () => Response.json({ nope: "BADBODY9" }), cause: "invalid_body" },
    ];
    for (const item of cases) {
      const { store, actor } = openBook();
      const { logger, lines } = recorder();
      const service = createFxRateService({ store, actor, logger, fetchFn: item.fetchFn });
      const quote = must(await service.getRate({
        requestId: `req-${item.name}`,
        workspaceId: "ws-p",
        baseCurrency: "USD",
        quoteCurrency: "CNY",
        rateDate: DAY,
      }));
      expect(quote.isFallback).toBe(true);
      expect(quote.rateE6).toBe(FALLBACK_CNY_PER_UNIT_E6.USD);
      expect(must(store.findFxRate(actor, "ws-p", "USD", "CNY", DAY))).toBeNull();
      const logged = lines.join("\n");
      expect(logged).toContain("fx_rate_fallback");
      expect(logged).toContain(`cause=${item.cause}`);
      expect(logged).not.toContain("BADBODY9");
    }
  });

  it("round-trips dual model config and logs only boolean status", async () => {
    const secrets = new Map<string, string>();
    const store: SecretStorePort = {
      async getSecret(key) {
        return secrets.get(key) ?? null;
      },
      async setSecret(key, value) {
        secrets.set(key, value);
      },
      async deleteSecret(key) {
        secrets.delete(key);
      },
    };
    const { logger, lines } = recorder();
    const config = {
      chat: { baseUrl: "https://example.invalid/v1", model: "chat-fixture", apiKey: "zz-apikey" },
      vision: { baseUrl: "https://example.invalid/vision", model: "vision-fixture", apiKey: "zz-apikey" },
    };
    await saveAiConfig(store, config, logger, "req-settings");
    expect(must(await loadAiConfig(store))).toEqual(config);
    const logged = lines.join("\n");
    expect(logged).toContain("settings_saved");
    expect(logged).toContain("chat_configured=true");
    expect(logged).toContain("vision_configured=true");
    expect(logged).not.toContain("zz-apikey");
    expect(logged).not.toContain("example.invalid");
  });

  it("keeps per-ledger drafts and ignores programmatic scroll for keyboard dismissal", () => {
    const store = createChatWorkspaceStore();
    store.getState().setDraft("personal", "个人草稿");
    store.getState().setDraft("company", "公司草稿");
    store.getState().setPendingCards("personal", [{ title: "饭", amountMinor: 100, workspaceType: "personal" }]);
    store.getState().setPendingCards("company", [{ title: "票", amountMinor: 200, workspaceType: "company" }]);
    store.getState().setCalendar("personal", { year: 2026, month: 12, filter: "subscription" });
    store.getState().setCalendar("company", { year: 2026, month: 1, filter: "ar_ap" });
    store.getState().setDraft("company", "公司草稿已改");
    expect(store.getState().book("personal").draftText).toBe("个人草稿");
    expect(store.getState().book("company").draftText).toBe("公司草稿已改");
    expect(store.getState().book("personal").pendingCards[0]?.title).toBe("饭");
    expect(store.getState().book("company").pendingCards[0]?.title).toBe("票");
    expect(store.getState().book("personal").calendar.filter).toBe("subscription");
    expect(store.getState().book("company").calendar.month).toBe(1);
    store.getState().beginProgrammaticScroll();
    store.getState().noteScroll();
    expect(store.getState().dismissKeyboard).toBe(false);
    store.getState().endProgrammaticScroll();
    store.getState().beginUserDrag();
    store.getState().noteScroll();
    expect(store.getState().dismissKeyboard).toBe(true);
    store.getState().clearDismissKeyboard();
    expect(store.getState().dismissKeyboard).toBe(false);
    store.getState().noteScroll();
    expect(store.getState().dismissKeyboard).toBe(true);
    store.getState().beginProgrammaticScroll();
    expect(store.getState().dismissKeyboard).toBe(false);
    expect(store.getState().book("personal").draftText).toBe("个人草稿");
  });

  it("returns one-to-one for the same currency and honors a custom rate url", async () => {
    const { store, actor } = openBook();
    let calls = 0;
    const urls: string[] = [];
    const service = createFxRateService({
      store,
      actor,
      logger: recorder().logger,
      buildUrl: (query) => `https://rates.example/v1?base=${query.baseCurrency}&quote=${query.quoteCurrency}`,
      fetchFn: async (url) => {
        calls += 1;
        urls.push(url);
        return Response.json({ rate_e6: 7_100_000 });
      },
    });
    const same = must(await service.getRate({
      requestId: "req-same",
      workspaceId: "ws-p",
      baseCurrency: "CNY",
      quoteCurrency: "CNY",
      rateDate: DAY,
    }));
    expect(same.rateE6).toBe(1_000_000);
    expect(same.isFallback).toBe(false);
    expect(same.source).toBe("identity");
    expect(calls).toBe(0);
    const cross = must(await service.getRate({
      requestId: "req-url",
      workspaceId: "ws-p",
      baseCurrency: "USD",
      quoteCurrency: "CNY",
      rateDate: DAY,
    }));
    expect(cross.rateE6).toBe(7_100_000);
    expect(urls).toEqual(["https://rates.example/v1?base=USD&quote=CNY"]);
  });
});
