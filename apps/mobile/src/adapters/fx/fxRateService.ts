import {
  FALLBACK_CNY_PER_UNIT_E6,
  crossRateE6,
  err,
  ok,
  type ActorContext,
  type AppLogger,
  type CurrencyCode,
  type DomainError,
  type FxRatePort,
  type FxRateQuery,
  type FxRateQuote,
  type Result,
} from "@flowbook/core";
import type { FxRateRecord } from "../sqlite/sqliteCatalog";

const MODULE = "mobile.fx";
const FX_TIMEOUT_MS = 3_500;

export interface FxCacheStore {
  findFxRate(
    actor: ActorContext,
    workspaceId: string,
    baseCurrency: string,
    quoteCurrency: string,
    rateDate: string,
  ): Result<FxRateRecord | null, DomainError>;
  saveFxRate(actor: ActorContext, rate: FxRateRecord): Result<FxRateRecord, DomainError>;
}

export interface FxRateServiceOptions {
  readonly store: FxCacheStore;
  readonly actor: ActorContext;
  readonly fetchFn: (url: string, signal?: AbortSignal) => Promise<Response>;
  readonly logger: AppLogger;
  readonly buildUrl?: (query: FxRateQuery) => string;
  readonly failureCooldownMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fallbackQuote(query: FxRateQuery): FxRateQuote {
  const rateE6 = query.quoteCurrency === "CNY" ? FALLBACK_CNY_PER_UNIT_E6[query.baseCurrency] : crossRateE6(query.baseCurrency, query.quoteCurrency);
  return {
    baseCurrency: query.baseCurrency,
    quoteCurrency: query.quoteCurrency,
    rateDate: query.rateDate,
    rateE6,
    isFallback: true,
    source: "fallback",
  };
}

function referenceUrl(query: FxRateQuery): string {
  return `https://open.er-api.com/v6/latest/${query.baseCurrency}`;
}

function withTimeout(fetchFn: FxRateServiceOptions["fetchFn"], url: string): Promise<Response> {
  const controller = new AbortController();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, FX_TIMEOUT_MS);
    fetchFn(url, controller.signal).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("network"));
      },
    );
  });
}

function decimalStringToE6(raw: string): number | null {
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    return null;
  }
  const dot = raw.indexOf(".");
  const whole = dot === -1 ? raw : raw.slice(0, dot);
  const frac = dot === -1 ? "" : raw.slice(dot + 1);
  const digits = `${whole}${frac.slice(0, 6).padEnd(6, "0")}`.replace(/^0+(?=\d)/, "");
  let value = 0;
  for (const char of digits) {
    value = value * 10 + (char.charCodeAt(0) - 48);
    if (!Number.isSafeInteger(value)) {
      return null;
    }
  }
  return value > 0 ? value : null;
}

function quotedDecimal(body: string, quote: string): number | null {
  if (!/^[A-Z]{3}$/.test(quote)) {
    return null;
  }
  const match = new RegExp(`"${quote}"\\s*:\\s*(\\d+(?:\\.\\d+)?)`).exec(body);
  const raw = match?.[1];
  return raw === undefined ? null : decimalStringToE6(raw);
}

function rateFromBody(body: string, quote: string): number | null {
  const quoted = quotedDecimal(body, quote);
  if (quoted !== null) {
    return quoted;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(body) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(payload)) {
    return null;
  }
  const legacy = payload.rate_e6;
  if (typeof legacy === "number" && Number.isSafeInteger(legacy) && legacy > 0) {
    return legacy;
  }
  return null;
}

export function createFxRateService(options: FxRateServiceOptions): FxRatePort {
  const { store, actor, fetchFn, logger } = options;
  const urlFor = options.buildUrl ?? referenceUrl;
  const cooldownMs = options.failureCooldownMs ?? 0;
  const cooledUntil = new Map<string, number>();

  function pairKey(query: FxRateQuery): string {
    return `${query.workspaceId}|${query.baseCurrency}|${query.quoteCurrency}`;
  }

  function cooling(query: FxRateQuery): boolean {
    if (cooldownMs <= 0) {
      return false;
    }
    const until = cooledUntil.get(pairKey(query));
    return until !== undefined && Date.now() < until;
  }

  function rememberFailure(query: FxRateQuery): void {
    if (cooldownMs > 0) {
      cooledUntil.set(pairKey(query), Date.now() + cooldownMs);
    }
  }

  function useFallback(query: FxRateQuery, cause: "offline" | "http_status" | "invalid_body", httpStatus: number | null): Result<FxRateQuote, DomainError> {
    logger.warn("fx_rate_fallback", query.requestId, MODULE, {
      cause,
      quote_currency: query.quoteCurrency,
      http_status: httpStatus,
    });
    rememberFailure(query);
    return ok(fallbackQuote(query));
  }

  return {
    async getRate(query: FxRateQuery): Promise<Result<FxRateQuote, DomainError>> {
      if (query.baseCurrency === query.quoteCurrency) {
        return ok({
          baseCurrency: query.baseCurrency,
          quoteCurrency: query.quoteCurrency,
          rateDate: query.rateDate,
          rateE6: 1_000_000,
          isFallback: false,
          source: "identity",
        });
      }
      const cached = store.findFxRate(actor, query.workspaceId, query.baseCurrency, query.quoteCurrency, query.rateDate);
      if (!cached.ok) {
        return err(cached.error);
      }
      if (cached.value && (!query.requireDateEvidence || cached.value.source === "public_dated")) {
        return ok({
          baseCurrency: query.baseCurrency,
          quoteCurrency: query.quoteCurrency,
          rateDate: query.rateDate,
          rateE6: cached.value.rateE6,
          isFallback: cached.value.source === "fallback",
          source: cached.value.source,
        });
      }
      if (cooling(query)) {
        return ok(fallbackQuote(query));
      }
      let response: Response;
      try {
        response = await withTimeout(fetchFn, urlFor(query));
      } catch {
        return useFallback(query, "offline", null);
      }
      if (!response.ok) {
        return useFallback(query, "http_status", response.status);
      }
      let body = "";
      try {
        body = await response.text();
      } catch {
        return useFallback(query, "invalid_body", response.status);
      }
      const evidence = /"time_last_update_unix"\s*:\s*(\d+)/.exec(body)?.[1];
      const published = evidence ? new Date(Number(evidence) * 1000) : null;
      const dated = published !== null && Number.isFinite(published.valueOf()) &&
        published.toISOString().slice(0, 10) === query.rateDate;
      if (query.requireDateEvidence && !dated) return useFallback(query, "invalid_body", response.status);
      const source = dated ? "public_dated" : "public";
      const rate = rateFromBody(body, query.quoteCurrency);
      if (rate === null) {
        return useFallback(query, "invalid_body", response.status);
      }
      const saved = store.saveFxRate(actor, {
        workspaceId: query.workspaceId,
        baseCurrency: query.baseCurrency,
        quoteCurrency: query.quoteCurrency,
        rateDate: query.rateDate,
        rateE6: rate,
        source,
      });
      if (!saved.ok) {
        return err(saved.error);
      }
      cooledUntil.delete(pairKey(query));
      return ok({
        baseCurrency: query.baseCurrency,
        quoteCurrency: query.quoteCurrency,
        rateDate: query.rateDate,
        rateE6: rate,
        isFallback: false,
        source,
      });
    },
  };
}
