import {
  FALLBACK_CNY_PER_UNIT_E6,
  calculateAssets,
  type CnyPerUnitE6,
  type CurrencyCode,
  type Workspace,
} from "@flowbook/core";
import { fallbackTable } from "../ui/model/assetView";
import { buildAssetsModel, type AssetsScreenModel, type ScreenFailure } from "../ui/model/core5Models";
import type { AppControllerDeps } from "./appControllerTypes";
import { todayOf } from "./controllerSupport";

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

async function liveTable(deps: AppControllerDeps, workspace: Workspace): Promise<{ readonly table: CnyPerUnitE6 | undefined; readonly offline: boolean }> {
  const accounts = deps.store.listAccounts(deps.actor, workspace.id);
  const currencies = new Set<Workspace["baseCurrency"]>();
  if (accounts.ok) {
    for (const account of accounts.value) {
      if (account.includeInNetWorth && account.currency !== "CNY" && account.currency !== workspace.baseCurrency) {
        currencies.add(account.currency);
      }
    }
  }
  if (currencies.size === 0) {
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
  void liveRatesFor(deps, workspace).catch(() => {});
}

export async function readAssets(
  deps: AppControllerDeps,
  workspace: Workspace,
  hidden: boolean,
): Promise<AssetsScreenModel | ScreenFailure> {
  const quoted = await liveTable(deps, workspace);
  const layers = quoted.table === undefined
    ? calculateAssets(deps.store, deps.actor, workspace.id)
    : calculateAssets(deps.store, deps.actor, workspace.id, quoted.table);
  if (!layers.ok) {
    return fail(deps.requestId(), layers.error.message);
  }
  const profiles = [];
  for (const snapshot of layers.value.accounts) {
    const account = deps.store.getAccount(deps.actor, snapshot.accountId);
    if (!account.ok) {
      continue;
    }
    const profile = deps.store.readAccountProfile(deps.actor, snapshot.accountId);
    profiles.push({
      id: account.value.id,
      name: account.value.name,
      groupKind: account.value.groupKind,
      currency: account.value.currency,
      included: snapshot.included,
      bankPresetCode: profile.ok ? profile.value.bankPresetCode : null,
      cardLast4: profile.ok ? profile.value.cardLast4 : null,
      amountMinor: snapshot.nativeMinor,
      baseEquivalentMinor: snapshot.valuationBaseMinor,
    });
  }
  return buildAssetsModel({
    layers: layers.value,
    profiles,
    currency: workspace.baseCurrency,
    hidden,
    rateTable: quoted.offline ? fallbackTable() : quoted.table ?? null,
    offlineFx: quoted.offline,
  });
}
