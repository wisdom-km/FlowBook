import {
  FALLBACK_CNY_PER_UNIT_E6,
  calculateAssets,
  type CnyPerUnitE6,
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
  const foreign = accounts.ok && accounts.value.some((account) => account.currency !== workspace.baseCurrency && account.includeInNetWorth);
  if (!foreign) {
    return { table: undefined, offline: false };
  }
  if (deps.fx === null) {
    return { table: undefined, offline: true };
  }
  const table: { -readonly [Key in keyof CnyPerUnitE6]: number } = { ...FALLBACK_CNY_PER_UNIT_E6 };
  let offline = false;
  for (const account of accounts.ok ? accounts.value : []) {
    if (account.currency === "CNY" || account.currency === workspace.baseCurrency) {
      continue;
    }
    const quote = await deps.fx.getRate({
      requestId: deps.requestId(),
      workspaceId: workspace.id,
      baseCurrency: account.currency,
      quoteCurrency: "CNY",
      rateDate: todayOf(deps.now()),
    });
    if (!quote.ok || quote.value.isFallback) {
      offline = true;
    }
    if (quote.ok) {
      table[account.currency] = quote.value.rateE6;
    }
  }
  return { table, offline };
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
