import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ok, convertMinor, crossRateE6, calculateAssets, voidEntry, type ActorContext, type FxRatePort } from "@flowbook/core";
import { expect, it } from "vitest";
import { createAppController } from "../src/composition/appController";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { openSqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { initializeTestData, openTestDataService } from "../src/adapters/sqlite/testData";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";
import { nodeFileSystem } from "./nodeFileSystem";

const now = "2026-12-27T00:00:00Z";
function fixture(fx: FxRatePort | null = null, baseCurrency: "CNY" | "USD" = "CNY") {
  const root = mkdtempSync(path.join(tmpdir(), "flowbook-s16-"));
  const original = openNodeSqlExecutor(path.join(root, "synthetic.db"));
  const reads = { calls: 0, rows: 0 };
  const db = {
    ...original,
    getAllSync(...args: Parameters<typeof original.getAllSync>) {
      const output = original.getAllSync(...args);
      reads.calls++;
      reads.rows += output.length;
      return output;
    },
    getFirstSync(...args: Parameters<typeof original.getFirstSync>) {
      reads.calls++;
      const row = original.getFirstSync(...args);
      if (row !== undefined && row !== null) reads.rows++;
      return row;
    },
  };
  const store = openSqliteLedgerStore(db);
  const actor: ActorContext = { userId: "s16", role: "owner", authorizedWorkspaceIds: [] };
  let counter = 0;
  const deps = { store, actor, logger: { info() {}, warn() {}, error() {} }, now: () => now, requestId: () => "r" + ++counter,
    entryId: () => "e" + ++counter, fx, gateway: null, chat: createChatWorkspaceStore() };
  const controller = createAppController(deps);
  const started = controller.completeColdStart({ personalName: "S16", companyName: "S16 company", baseCurrency, presetCodes: [] });
  if (!started.ok) throw new Error(started.message);
  initializeTestData(db);
  const batches = openTestDataService(db, deps, root, { ...nodeFileSystem(), removeDirectory: () => {} });
  function account(name: string, currency: "CNY" | "USD" | "HKD", openingBalanceText: string) {
    const created = controller.createAccountFromPicker({ name, currency, openingBalanceText, last4: "",
      groupKind: "liquid", includeInNetWorth: true, presetCode: null });
    if (!created.ok) throw new Error(created.message);
    return created.accountId;
  }
  return { controller, reads, store, actor, workspaceId: started.personalId, companyId: started.companyId, batches, account,
    cleanup: () => { store.close(); rmSync(root, { recursive: true, force: true }); } };
}

it.each([100, 1000, 5000, 10000])("reads account totals with bounded rows for %d entries", async (size) => {
  const f = fixture();
  try {
    f.account("Synthetic cash", "CNY", "10");
    expect(f.batches.generate(f.workspaceId, size).ok).toBe(true);
    const result = await f.controller.assets();
    const sample = () => { f.reads.calls = 0; f.reads.rows = 0; };
    sample();
    const start = performance.now();
    const fresh = await f.controller.assets();
    const ms = Math.round(performance.now() - start);
    const rowCount = f.reads.rows;
    if (process.env.FLOWBOOK_TEST_TIMINGS === "1") process.stdout.write(JSON.stringify({ size, ms, ...f.reads }) + "\n");
    expect(result.ok && result.netWorthMinor).toBe(1000 + size * 200);
    expect(fresh).toEqual(result);
    expect(rowCount).toBeLessThan(70);
  } finally { f.cleanup(); }
});

it("leaves zero foreign balances independent of unresolved quotations", async () => {
  const queries: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const fx: FxRatePort = { async getRate(query) {
    queries.push(query.baseCurrency);
    await pending;
    return ok({ ...query, rateE6: 7_000_000, source: "fixture", isFallback: false });
  } };
  const f = fixture(fx);
  try {
    f.account("Cash", "CNY", "10");
    f.account("USD empty", "USD", "0");
    f.account("HKD empty", "HKD", "0");
    const opened = await Promise.race([f.controller.assets(), new Promise<null>(r => setTimeout(() => r(null), 700))]);
    expect(opened?.ok && opened.netWorthMinor).toBe(1000);
    expect(queries).toEqual([]);
  } finally { release(); f.cleanup(); }
});

it("returns a local snapshot even when the base currency itself needs a quote", async () => {
  const f = fixture(null, "USD");
  try {
    f.account("Only CNY", "CNY", "70");
    expect(f.store.saveFxRate(f.actor, { workspaceId: f.workspaceId, baseCurrency: "USD", quoteCurrency: "CNY",
      rateDate: "2026-12-26", rateE6: 7_000_000, source: "fixture" }).ok).toBe(true);
    const result = await f.controller.assets();
    expect(result.ok && result.netWorthMinor).toBe(1000);
    expect(result.ok && result.fxNote).toContain("缓存");
    const expected = calculateAssets(f.store, f.actor, f.workspaceId);
    expect(expected.ok).toBe(true);
  } finally { f.cleanup(); }
});

function switchTo(f: ReturnType<typeof fixture>, id: string) {
  expect(f.controller.requestSwitch(id).ok).toBe(true);
  expect(f.controller.confirmSwitch().ok).toBe(true);
}

it("keeps historical and native balances identical to the per-line path after a reversal", async () => {
  const f = fixture();
  try {
    f.account("Cash", "CNY", "30");
    f.account("FX", "USD", "10");
    expect(f.controller.postManual({ amountMinor: 900, txDate: "2026-12-27", description: "S16 expense" }).posted).toBe(true);
    const entries = f.store.listEntries(f.actor, f.workspaceId);
    if (!entries.ok || !entries.value[0]) throw new Error("fixture missing");
    const reversed = voidEntry(f.store, { actor: f.actor, requestId: "s16-void", nowIso: now, logger: { info() {}, warn() {}, error() {} } },
      { workspaceId: f.workspaceId, entryId: entries.value[0].id, voidEntryId: "s16-reversal" });
    expect(reversed.ok).toBe(true);
    const legacy = Object.create(f.store) as typeof f.store;
    Object.defineProperty(legacy, "listAccountActivityTotals", { value: undefined });
    expect(calculateAssets(f.store, f.actor, f.workspaceId)).toEqual(calculateAssets(legacy, f.actor, f.workspaceId));
  } finally { f.cleanup(); }
});

it("deduplicates an asset quote and drops an expired refresh after a workspace switch", async () => {
  let release!: () => void;
  let signal!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const began = new Promise<void>(resolve => { signal = resolve; });
  let calls = 0;
  const f = fixture({ async getRate(query) {
    calls++;
    signal();
    await pending;
    return ok({ ...query, rateE6: 7_200_000, source: "fixture", isFallback: false });
  } });
  try {
    f.account("USD", "USD", "10");
    const leaked: number[] = [];
    const refresh = { isCurrent: () => true, publish: (model: {netWorthMinor:number}) => leaked.push(model.netWorthMinor) };
    const fallback = await f.controller.assets(refresh);
    expect(fallback.ok && fallback.netWorthMinor).toBe(convertMinor(1000, crossRateE6("USD", "CNY"), "USD", "CNY"));
    await f.controller.assets(refresh);
    await began;
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(calls).toBe(1);
    if (f.companyId === null) throw new Error("company missing");
    switchTo(f, f.companyId);
    f.account("Company CNY", "CNY", "25");
    release();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(leaked).toEqual([]);
    const distinct = await f.controller.assets();
    expect(distinct.ok && distinct.netWorthMinor).toBe(2500);
  } finally { release(); f.cleanup(); }
});

it("re-reads same-book mutations and rejects a late visible refresh after privacy changes", async () => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const f = fixture({ async getRate(query) {
    await pending;
    return ok({ ...query, rateE6: 7_200_000, source: "fixture", isFallback: false });
  } });
  try {
    f.account("CNY", "CNY", "50");
    f.account("USD", "USD", "10");
    let visibleCallbacks = 0;
    const visible = await f.controller.assets({ isCurrent: () => true, publish: () => { visibleCallbacks++; } });
    expect(visible.ok).toBe(true);
    expect(f.controller.postManual({ amountMinor: 1000, txDate: "2026-12-27", description: "S16 new" }).posted).toBe(true);
    f.controller.setPrivacyHidden(true);
    let applied!: (amount: number) => void;
    const refreshed = new Promise<number>(resolve => { applied = resolve; });
    const masked = await f.controller.assets({ isCurrent: () => true, publish: model => applied(model.netWorthMinor) });
    expect(masked.ok && masked.netWorthMinor).toBe(4000 + convertMinor(1000, crossRateE6("USD","CNY"), "USD", "CNY"));
    release();
    expect(await refreshed).toBe(11200);
    expect(visibleCallbacks).toBe(0);
  } finally { release(); f.cleanup(); }
});
