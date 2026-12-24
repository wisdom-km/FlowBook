import { describe, expect, it, vi } from "vitest";
import {
  BANK_PRESETS,
  LogLine,
  domainError,
  err,
  ok,
  type ActorContext,
  type AiDualModelConfig,
  type AppLogger,
  type LogFields,
  type SecretStorePort,
} from "@flowbook/core";
import { createOpenAiGateway, type GatewayFetch } from "../src/adapters/ai/openAiGateway";
import { createFxRateService, type FxCacheStore } from "../src/adapters/fx/fxRateService";
import type { FxRateRecord } from "../src/adapters/sqlite/sqliteCatalog";
import { saveAiConfig } from "../src/adapters/secrets/aiConfigStore";
import type { AppControllerDeps } from "../src/composition/appControllerTypes";
import { formatModelProbe, testModelConnection } from "../src/composition/settingsOps";
import { fundingChoices, transitionAccountId } from "../src/composition/manualEntryChoices";
import type { UtilityHost } from "../src/composition/utilityHost";
import { decideHardwareBack, type BackNavState } from "../src/ui/screens/backNavigation";
import { shouldRelockOnForeground } from "../src/ui/screens/biometricRelock";
import { bankShort, hasBankIcon } from "../src/ui/tokens/bankPalette";

const SENTINEL = "sk-phase5a-sentinel-key";
const ACTOR: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p"] };
const HOME: BackNavState = {
  cardOpen: false,
  switchOpen: false,
  calendarOpen: false,
  overlayDepth: 0,
  stackDepth: 0,
  tab: "ai",
  exitArmedAt: null,
};

function recorder(): { logger: AppLogger; lines: string[] } {
  const lines: string[] = [];
  const write = (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      lines.push(LogLine.format({ timestamp: "2026-12-24T00:00:00.000Z", level, event, requestId, module, fields }));
    };
  return { lines, logger: { info: write("INFO"), warn: write("WARN"), error: write("ERROR") } };
}

function clock(): () => number {
  let value = 1_000;
  return () => {
    const current = value;
    value += 12;
    return current;
  };
}

function memoryFx(): FxCacheStore & { readonly saved: FxRateRecord[] } {
  const saved: FxRateRecord[] = [];
  return {
    saved,
    findFxRate(_actor, workspaceId, baseCurrency, quoteCurrency, rateDate) {
      const found = saved.find((row) =>
        row.workspaceId === workspaceId && row.baseCurrency === baseCurrency && row.quoteCurrency === quoteCurrency && row.rateDate === rateDate,
      ) ?? null;
      return ok(found);
    },
    saveFxRate(_actor, rate) {
      saved.push(rate);
      return ok(rate);
    },
  };
}

function probeHost(input: {
  readonly logger: AppLogger;
  readonly secrets: SecretStorePort;
  readonly openGateway: (config: AiDualModelConfig) => ReturnType<typeof createOpenAiGateway>;
  readonly requestId: string;
}): UtilityHost {
  const deps = {
    store: {},
    logger: input.logger,
    gateway: null,
    fx: null,
    chat: {},
    actor: ACTOR,
    now: () => "2026-12-24T00:00:00.000Z",
    requestId: () => input.requestId,
    entryId: () => "entry-1",
    device: {
      fs: {},
      db: {},
      dbPath: "unused",
      filesRoot: "unused",
      secrets: input.secrets,
      openGateway: input.openGateway,
      openAt: () => {
        throw new Error("unused");
      },
    },
  } as unknown as AppControllerDeps;
  return {
    deps,
    current: () => null,
    workspaces: () => [],
    setCurrent: () => undefined,
    suggestions: new Map(),
    confirmed: new Set(),
    forgetCard: () => undefined,
    confirmCard: () => ({
      ok: false,
      posted: false,
      requestId: input.requestId,
      reasonCode: null,
      message: "unused",
      netWorthMinor: null,
      liquidMinor: null,
      valuationMinor: null,
      receivableMinor: null,
      liabilityMinor: null,
    }),
    database: () => null,
    setDatabase: () => undefined,
    adoptStore: () => undefined,
    adoptGateway: () => undefined,
    setPrivacy: () => undefined,
    replaceThread: () => undefined,
  };
}

describe("phase 5A device polish", () => {
  it("walks hardware back from drawers to a second exit press", () => {
    const busy: BackNavState = { ...HOME, cardOpen: true, switchOpen: true, calendarOpen: true, overlayDepth: 1, stackDepth: 1, tab: "ledger" };
    expect(decideHardwareBack(busy, 0).effect.type).toBe("close-card");
    expect(decideHardwareBack({ ...busy, cardOpen: false }, 0).effect.type).toBe("close-switch");
    expect(decideHardwareBack({ ...busy, cardOpen: false, switchOpen: false }, 0).effect.type).toBe("close-calendar");
    expect(decideHardwareBack({ ...busy, cardOpen: false, switchOpen: false, calendarOpen: false }, 0).effect.type).toBe("pop-overlay");
    expect(decideHardwareBack({ ...HOME, stackDepth: 1, tab: "ledger" }, 0).effect.type).toBe("pop-stack");
    expect(decideHardwareBack({ ...HOME, tab: "assets" }, 0).effect.type).toBe("show-ai");
    const armed = decideHardwareBack(HOME, 5_000);
    expect(armed.effect.type).toBe("arm-exit");
    expect(armed.exitArmedAt).toBe(5_000);
    expect(decideHardwareBack({ ...HOME, exitArmedAt: 5_000 }, 7_000).effect.type).toBe("exit-app");
    const reset = decideHardwareBack({ ...HOME, exitArmedAt: 5_000 }, 7_001);
    expect(reset.effect.type).toBe("arm-exit");
    expect(reset.exitArmedAt).toBe(7_001);
  });

  it("formats a live probe without writing the api key", async () => {
    const { logger, lines } = recorder();
    const fetchFn: GatewayFetch = async (_url, init) => {
      expect(init.headers.authorization).toBe(`Bearer ${SENTINEL}`);
      expect(init.body).toContain("\"max_tokens\":8");
      return new Response("pong", { status: 200 });
    };
    const gateway = createOpenAiGateway({
      chat: { baseUrl: "https://probe.example", model: "probe-chat", apiKey: SENTINEL },
      vision: { baseUrl: "https://probe.example", model: "probe-vision", apiKey: SENTINEL },
      logger,
      fetchFn,
      now: clock(),
    });
    const okProbe = await gateway.testModelConnection({
      requestId: "req-ok",
      role: "chat",
      baseUrl: "https://probe.example",
      model: "probe-chat",
      apiKey: SENTINEL,
    });
    expect(formatModelProbe(okProbe, "req-ok")).toBe("连通成功 · 12 ms");
    const denied = await createOpenAiGateway({
      chat: { baseUrl: "https://probe.example", model: "probe-chat", apiKey: SENTINEL },
      vision: { baseUrl: "https://probe.example", model: "probe-vision", apiKey: SENTINEL },
      logger,
      fetchFn: async () => new Response("no", { status: 401 }),
      now: clock(),
    }).testModelConnection({ requestId: "req-401", role: "vision", baseUrl: "https://probe.example", model: "probe-vision", apiKey: SENTINEL });
    expect(formatModelProbe(denied, "req-401")).toBe("连通失败（HTTP 401）· req-401");
    const timed = await createOpenAiGateway({
      chat: { baseUrl: "https://probe.example", model: "probe-chat", apiKey: SENTINEL },
      vision: { baseUrl: "https://probe.example", model: "probe-vision", apiKey: SENTINEL },
      logger,
      fetchFn: () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        return Promise.reject(error);
      },
      now: clock(),
    }).testModelConnection({ requestId: "req-time", role: "chat", baseUrl: "https://probe.example", model: "probe-chat", apiKey: SENTINEL });
    expect(formatModelProbe(timed, "req-time")).toBe("连通失败（超时）· req-time");
    const text = lines.join("\n");
    expect(text).toContain("ai_request_done");
    expect(text).toContain("ai_request_failed");
    expect(text).not.toContain(SENTINEL);
    expect(text).not.toContain("pong");
  });

  it("uses the stored key when the typed key is blank", async () => {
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
    await saveAiConfig(store, {
      chat: { baseUrl: "https://probe.example", model: "probe-chat", apiKey: SENTINEL },
      vision: { baseUrl: "https://probe.example", model: "probe-vision", apiKey: SENTINEL },
    }, logger, "req-save");
    let seen = "";
    const viewed = await testModelConnection(probeHost({
      logger,
      secrets: store,
      requestId: "req-stored",
      openGateway: (config) => {
        seen = config.chat.apiKey;
        return createOpenAiGateway({
          chat: config.chat,
          vision: config.vision,
          logger,
          now: clock(),
          fetchFn: async () => new Response("pong", { status: 200 }),
        });
      },
    }), "chat", {
      chatBaseUrl: "https://probe.example",
      chatModel: "probe-chat",
      chatApiKey: "",
      visionBaseUrl: "https://probe.example",
      visionModel: "probe-vision",
      visionApiKey: "",
    });
    expect(seen).toBe(SENTINEL);
    expect(viewed.ok).toBe(true);
    if (viewed.ok) {
      expect(viewed.message).toBe("连通成功 · 12 ms");
    }
    expect(lines.join("\n")).not.toContain(SENTINEL);
  });

  it("hides internal transition accounts from payment choices", () => {
    const rows = [
      { id: "cash", name: "微信零钱", includeInNetWorth: true },
      { id: "adj", name: "校准调整", includeInNetWorth: false },
      { id: "spend", name: "日常支出", includeInNetWorth: false },
      { id: "earn", name: "日常收入", includeInNetWorth: true },
    ];
    expect(fundingChoices(rows).map((row) => row.name)).toEqual(["微信零钱"]);
    expect(transitionAccountId(rows, "expense")).toBe("spend");
    expect(transitionAccountId(rows, "income")).toBe("earn");
  });

  it("parses an open.er-api decimal into a cached rate_e6", async () => {
    const book = memoryFx();
    const { logger, lines } = recorder();
    const service = createFxRateService({
      store: book,
      actor: ACTOR,
      logger,
      fetchFn: async () => new Response("{\"base_code\":\"USD\",\"rates\":{\"CNY\":7.2345}}", { status: 200 }),
    });
    const quote = await service.getRate({
      requestId: "req-fx",
      workspaceId: "ws-p",
      baseCurrency: "USD",
      quoteCurrency: "CNY",
      rateDate: "2026-12-24",
    });
    expect(quote.ok).toBe(true);
    if (quote.ok) {
      expect(quote.value.rateE6).toBe(7_234_500);
      expect(quote.value.source).toBe("public");
    }
    expect(book.saved[0]?.rateE6).toBe(7_234_500);
    expect(lines.join("\n")).not.toContain("7.2345");
  });

  it("logs one fallback when the public rate times out", async () => {
    vi.useFakeTimers();
    try {
      const { logger, lines } = recorder();
      const service = createFxRateService({
        store: memoryFx(),
        actor: ACTOR,
        logger,
        fetchFn: () => new Promise<Response>(() => undefined),
      });
      const pending = service.getRate({
        requestId: "req-slow",
        workspaceId: "ws-p",
        baseCurrency: "USD",
        quoteCurrency: "CNY",
        rateDate: "2026-12-24",
      });
      await vi.advanceTimersByTimeAsync(10_000);
      const quote = await pending;
      expect(quote.ok).toBe(true);
      if (quote.ok) {
        expect(quote.value.isFallback).toBe(true);
        expect(quote.value.source).toBe("fallback");
      }
      expect(lines.filter((line) => line.includes("fx_rate_fallback"))).toHaveLength(1);
      expect(lines.join("\n")).toContain("cause=offline");
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives every bank preset a token color and a vector mark", () => {
    expect(BANK_PRESETS).toHaveLength(34);
    for (const preset of BANK_PRESETS) {
      expect(hasBankIcon(preset.code)).toBe(true);
      expect(bankShort(preset.code).length).toBeGreaterThan(0);
      expect(bankShort(preset.code)).not.toBe("户");
    }
    expect(shouldRelockOnForeground("background", "active")).toBe(true);
    expect(shouldRelockOnForeground("inactive", "active")).toBe(false);
  });

  it("keeps a network failure readable", () => {
    const failed = err(domainError("gateway_failed", "network"));
    expect(formatModelProbe(failed, "req-net")).toBe("连通失败（网络错误）· req-net");
  });
});
