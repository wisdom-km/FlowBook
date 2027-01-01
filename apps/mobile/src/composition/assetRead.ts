import {
  FALLBACK_CNY_PER_UNIT_E6,
  readAssetBalances,
  valueAssetBalances,
  type AssetBalances,
  type FxRateQuote,
  type CnyPerUnitE6,
  type CurrencyCode,
  type Workspace,
} from "@flowbook/core";
import { buildAssetsModel, type AssetsScreenModel, type ScreenFailure } from "../ui/model/core5Models";
import type { AppControllerDeps } from "./appControllerTypes";
import { todayOf } from "./controllerSupport";

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

async function liveTable(deps: AppControllerDeps, workspace: Workspace): Promise<{ readonly table: CnyPerUnitE6 | undefined; readonly offline: boolean }> {
  const currencies = foreignCurrencies(deps, workspace);
  if (currencies.length === 0) {
    return { table: undefined, offline: false };
  }
  if (deps.fx === null) {
    return { table: undefined, offline: true };
  }
  const table: { -readonly [Key in keyof CnyPerUnitE6]: number } = { ...FALLBACK_CNY_PER_UNIT_E6 };
  let offline = false;
  for (const currency of currencies) {
    const quote = await deps.fx.getRate({
      requestId: deps.requestId(),
      workspaceId: workspace.id,
      baseCurrency: currency,
      quoteCurrency: "CNY",
      rateDate: todayOf(deps.now()),
    });
    if (!quote.ok || quote.value.isFallback) {
      offline = true;
    }
    if (quote.ok) {
      table[currency] = quote.value.rateE6;
    }
  }
  return { table, offline };
}

export async function liveRatesFor(deps: AppControllerDeps, workspace: Workspace): Promise<CnyPerUnitE6 | undefined> {
  const quoted = await liveTable(deps, workspace);
  return quoted.table;
}

function foreignCurrencies(deps: AppControllerDeps, workspace: Workspace): CurrencyCode[] {
  const accounts = deps.store.listAccounts(deps.actor, workspace.id);
  if (!accounts.ok) {
    return [];
  }
  const found: CurrencyCode[] = [];
  for (const account of accounts.value) {
    if (!account.includeInNetWorth || account.currency === "CNY" || account.currency === workspace.baseCurrency) {
      continue;
    }
    if (!found.includes(account.currency)) {
      found.push(account.currency);
    }
  }
  return found;
}

function quotedRate(deps: AppControllerDeps, workspace: Workspace, currency: CurrencyCode, today: string): number | null {
  const todayHit = deps.store.findFxRate(deps.actor, workspace.id, currency, "CNY", today);
  if (todayHit.ok && todayHit.value !== null && todayHit.value.source !== "fallback") {
    return todayHit.value.rateE6;
  }
  const latest = deps.store.findLatestFxRate(deps.actor, workspace.id, currency, "CNY");
  if (latest.ok && latest.value !== null) {
    return latest.value.rateE6;
  }
  return null;
}

export function cachedRatesFor(deps: AppControllerDeps, workspace: Workspace): CnyPerUnitE6 | undefined {
  const currencies = foreignCurrencies(deps, workspace);
  if (currencies.length === 0) {
    return undefined;
  }
  const today = todayOf(deps.now());
  const table: { -readonly [Key in keyof CnyPerUnitE6]: number } = { ...FALLBACK_CNY_PER_UNIT_E6 };
  for (const currency of currencies) {
    const rate = quotedRate(deps, workspace, currency, today);
    if (rate !== null) {
      table[currency] = rate;
    }
  }
  return table;
}

export function refreshRatesInBackground(deps: AppControllerDeps, workspace: Workspace): void {
  const currencies = foreignCurrencies(deps, workspace);
  if (currencies.length === 0) {
    return;
  }
  const today = todayOf(deps.now());
  const fresh = currencies.every((currency) => {
    const hit = deps.store.findFxRate(deps.actor, workspace.id, currency, "CNY", today);
    return hit.ok && hit.value !== null && hit.value.source !== "fallback";
  });
  if (fresh) {
    return;
  }
  void liveRatesFor(deps, workspace).catch(() => {
    deps.logger.warn("fx_rate_fallback", deps.requestId(), "mobile.fx", {
      cause: "offline",
      quote_currency: workspace.baseCurrency,
      http_status: null,
    });
  });
}

export interface AssetRefresh {
  readonly isCurrent: () => boolean;
  readonly publish: (model: AssetsScreenModel) => void;
}

type AssetRate = { readonly rateE6: number; readonly source: "live" | "cached" | "fallback" };

function isReferenceRate(rate: number): boolean {
  return Number.isSafeInteger(rate) && rate > 0;
}

function assetCurrencies(input: AssetBalances): readonly CurrencyCode[] {
  const base = input.workspace.baseCurrency;
  const foreign = input.balances.filter(row => row.nativeMinor !== 0 && row.account.includeInNetWorth && row.account.currency !== base)
    .map(row => row.account.currency);
  if (!foreign.length) return [];
  return [...new Set([...foreign, base])].filter(currency => currency !== "CNY");
}

function selectAssetRates(deps: AppControllerDeps, input: AssetBalances, overlays: ReadonlyMap<CurrencyCode, FxRateQuote>) {
  const today = todayOf(deps.now());
  const table = { ...FALLBACK_CNY_PER_UNIT_E6 };
  const pending: CurrencyCode[] = [];
  let usesFallback = false;
  let usesCache = false;
  for (const currency of assetCurrencies(input)) {
    const overlay = overlays.get(currency);
    const exact = deps.store.findFxRate(deps.actor, input.workspace.id, currency, "CNY", today);
    const stored = exact.ok ? exact.value : null;
    let chosen: AssetRate;
    if (overlay && overlay.rateDate === today && !overlay.isFallback && isReferenceRate(overlay.rateE6)) {
      chosen = { rateE6: overlay.rateE6, source: "live" };
    } else if (stored && stored.source !== "fallback" && isReferenceRate(stored.rateE6)) {
      chosen = { rateE6: stored.rateE6, source: "live" };
    } else {
      pending.push(currency);
      const last = deps.store.findLatestFxRate(deps.actor, input.workspace.id, currency, "CNY");
      const historical = last.ok ? last.value : null;
      chosen = historical && historical.source !== "fallback" && historical.rateDate < today && isReferenceRate(historical.rateE6)
        ? { rateE6: historical.rateE6, source: "cached" } : { rateE6: table[currency], source: "fallback" };
    }
    table[currency] = chosen.rateE6;
    usesFallback ||= chosen.source === "fallback";
    usesCache ||= chosen.source === "cached";
  }
  return { table, pending, usesFallback, usesCache };
}

const inFlight = new WeakMap<AppControllerDeps, Map<string, Promise<FxRateQuote | null>>>();
function quoteAssetRate(deps: AppControllerDeps, workspace: Workspace, currency: CurrencyCode, date: string): Promise<FxRateQuote | null> {
  if (deps.fx === null) return Promise.resolve(null);
  const requests = inFlight.get(deps) ?? new Map();
  inFlight.set(deps, requests);
  const key = `${workspace.id}:${currency}:${date}`;
  const previous = requests.get(key);
  if (previous) return previous;
  const provider = deps.fx;
  const requestId = deps.requestId();
  const next = Promise.resolve().then(() => provider.getRate({
    requestId, workspaceId: workspace.id, baseCurrency: currency, quoteCurrency: "CNY", rateDate: date,
  })).then(result => {
    if (!result.ok || result.value.isFallback || result.value.baseCurrency !== currency ||
      result.value.quoteCurrency !== "CNY" || result.value.rateDate !== date || !isReferenceRate(result.value.rateE6)) return null;
    return result.value;
  }).catch(() => {
    deps.logger.warn("fx_rate_fallback", requestId, "mobile.fx", { cause: "offline", quote_currency: "CNY", http_status: null });
    return null;
  }).finally(() => requests.delete(key));
  requests.set(key, next);
  return next;
}

function composeAssetModel(deps: AppControllerDeps, input: AssetBalances, hidden: boolean, rates: ReturnType<typeof selectAssetRates>): AssetsScreenModel {
  const layers = valueAssetBalances(input, rates.table);
  const profiles = deps.store.readAccountProfiles?.(deps.actor, input.workspace.id);
  const display = profiles?.ok ? new Map(profiles.value.map(profile => [profile.id, profile])) : null;
  const snapshots = new Map(layers.accounts.map(row => [row.accountId, row]));
  const model = buildAssetsModel({
    layers,
    profiles: input.balances.flatMap(({ account, nativeMinor }) => {
      // Hide retired rows without suppressing an unexpected balance from older books.
      if (account.archivedAt !== null && nativeMinor === 0) return [];
      const row = snapshots.get(account.id);
      if (!row) return [];
      const fallback = display ? undefined : deps.store.readAccountProfile(deps.actor, account.id);
      const profile = display?.get(account.id) ?? (fallback?.ok ? fallback.value : undefined);
      return [{
        id: account.id, name: account.name, groupKind: account.groupKind, currency: account.currency, included: row.included,
        bankPresetCode: profile?.bankPresetCode ?? null, cardLast4: profile?.cardLast4 ?? null,
        amountMinor: row.nativeMinor, baseEquivalentMinor: row.valuationBaseMinor,
      }];
    }),
    currency: input.workspace.baseCurrency, hidden, rateTable: rates.table, offlineFx: rates.usesFallback,
  });
  if (!assetCurrencies(input).length) return { ...model, fxNote: "" };
  if (rates.usesCache) return { ...model, fxNote: rates.usesFallback ? "参考汇率 · 缓存与离线估算" : "参考汇率 · 历史缓存估算" };
  return model;
}

export async function readAssets(
  deps: AppControllerDeps,
  workspace: Workspace,
  hidden: boolean,
  refresh?: AssetRefresh,
): Promise<AssetsScreenModel | ScreenFailure> {
  try {
    const initial = readAssetBalances(deps.store, deps.actor, workspace.id);
    if (!initial.ok) return fail(deps.requestId(), initial.error.message);
    const rates = selectAssetRates(deps, initial.value, new Map());
    const model = composeAssetModel(deps, initial.value, hidden, rates);
    if (refresh && deps.fx && rates.pending.length) {
      const date = todayOf(deps.now());
      // Return a committed local snapshot before starting any network work.
      setTimeout(() => {
        if (!refresh.isCurrent()) return;
        void Promise.all(rates.pending.map(currency => quoteAssetRate(deps, workspace, currency, date))).then(quotes => {
          if (!refresh.isCurrent() || todayOf(deps.now()) !== date) return;
          const accepted = new Map(quotes.flatMap(quote => quote ? [[quote.baseCurrency, quote] as const] : []));
          if (!accepted.size) return;
          const current = readAssetBalances(deps.store, deps.actor, workspace.id);
          if (current.ok && refresh.isCurrent()) {
            refresh.publish(composeAssetModel(deps, current.value, hidden, selectAssetRates(deps, current.value, accepted)));
          }
        }).catch(() => deps.logger.warn("asset_read_failed", deps.requestId(), "mobile.assets", { reason_code: "refresh_failed" }));
      }, 0);
    }
    return model;
  } catch {
    const requestId = deps.requestId();
    deps.logger.warn("asset_read_failed", requestId, "mobile.assets", { reason_code: "local_read_failed" });
    return fail(requestId, "资产暂时没有读出来。请返回后重试。");
  }
}
