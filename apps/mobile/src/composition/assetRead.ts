import {
  FALLBACK_CNY_PER_UNIT_E6,
  calculateAssets,
  type CnyPerUnitE6,
  type Workspace,
} from "@flowbook/core";
import { buildAssetsModel, type AssetsScreenModel, type ScreenFailure } from "../ui/model/core5Models";
import type { AppControllerDeps } from "./appControllerTypes";
import { todayOf } from "./controllerSupport";

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

async function liveTable(deps: AppControllerDeps, workspace: Workspace): Promise<CnyPerUnitE6 | undefined> {
  if (deps.fx === null) {
    return undefined;
  }
  const accounts = deps.store.listAccounts(deps.actor, workspace.id);
  if (!accounts.ok || accounts.value.every((account) => account.currency === workspace.baseCurrency)) {
    return undefined;
  }
  const table: { -readonly [Key in keyof CnyPerUnitE6]: number } = { ...FALLBACK_CNY_PER_UNIT_E6 };
  for (const account of accounts.value) {
    if (account.currency === "CNY") {
      continue;
    }
    const quote = await deps.fx.getRate({
      requestId: deps.requestId(),
      workspaceId: workspace.id,
      baseCurrency: account.currency,
      quoteCurrency: "CNY",
      rateDate: todayOf(deps.now()),
    });
    if (quote.ok) {
      table[account.currency] = quote.value.rateE6;
    }
  }
  return table;
}

export async function readAssets(
  deps: AppControllerDeps,
  workspace: Workspace,
  hidden: boolean,
): Promise<AssetsScreenModel | ScreenFailure> {
  const table = await liveTable(deps, workspace);
  const layers = table === undefined
    ? calculateAssets(deps.store, deps.actor, workspace.id)
    : calculateAssets(deps.store, deps.actor, workspace.id, table);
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
    });
  }
  return buildAssetsModel({ layers: layers.value, profiles, currency: workspace.baseCurrency, hidden });
}
