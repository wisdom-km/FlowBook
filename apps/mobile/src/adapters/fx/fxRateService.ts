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
  readonly fetchFn: (url: string) => Promise<Response>;
  readonly logger: AppLogger;
  readonly buildUrl?: (query: FxRateQuery) => string;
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
  return `https://example.invalid/fx?base=${query.baseCurrency}&quote=${query.quoteCurrency}&date=${query.rateDate}`;
}

export function createFxRateService(options: FxRateServiceOptions): FxRatePort {
  const { store, actor, fetchFn, logger } = options;
  const urlFor = options.buildUrl ?? referenceUrl;

  function useFallback(query: FxRateQuery, cause: "offline" | "http_status" | "invalid_body", httpStatus: number | null): Result<FxRateQuote, DomainError> {
    logger.warn("fx_rate_fallback", query.requestId, MODULE, {
      cause,
      quote_currency: query.quoteCurrency,
      http_status: httpStatus,
    });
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
      if (cached.value) {
        return ok({
          baseCurrency: query.baseCurrency,
          quoteCurrency: query.quoteCurrency,
          rateDate: query.rateDate,
          rateE6: cached.value.rateE6,
          isFallback: cached.value.source === "fallback",
          source: cached.value.source,
        });
      }
      let response: Response;
      try {
        response = await fetchFn(urlFor(query));
      } catch {
        return useFallback(query, "offline", null);
      }
      if (!response.ok) {
        return useFallback(query, "http_status", response.status);
      }
      let payload: unknown;
      try {
        payload = (await response.json()) as unknown;
      } catch {
        return useFallback(query, "invalid_body", response.status);
      }
      const rate = isRecord(payload) ? payload.rate_e6 : undefined;
      if (typeof rate !== "number" || !Number.isSafeInteger(rate) || rate <= 0) {
        return useFallback(query, "invalid_body", response.status);
      }
      const saved = store.saveFxRate(actor, {
        workspaceId: query.workspaceId,
        baseCurrency: query.baseCurrency,
        quoteCurrency: query.quoteCurrency,
        rateDate: query.rateDate,
        rateE6: rate,
        source: "public",
      });
      if (!saved.ok) {
        return err(saved.error);
      }
      return ok({
        baseCurrency: query.baseCurrency,
        quoteCurrency: query.quoteCurrency,
        rateDate: query.rateDate,
        rateE6: rate,
        isFallback: false,
        source: "public",
      });
    },
  };
}
