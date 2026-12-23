import { describe, expect, it } from "vitest";
import {
  FALLBACK_CNY_PER_UNIT_E6,
  calculateAssets,
  calculateHistoricalActivity,
  postStandard,
} from "../src/index";
import { account, capture, must, personalBook, DAY, PERIOD, workspace, actor } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

describe("locked historical rate", () => {
  it("keeps the posted base amount when the live reference rate changes (AC-03)", () => {
    const ws = workspace("ws-fx", "personal", "CNY");
    const who = actor("owner", [ws.id]);
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({ id: "usd", workspaceId: ws.id, groupKind: "liquid", currency: "USD", openingRateE6: 7_200_000 }),
        account({
          id: "usd-income",
          workspaceId: ws.id,
          groupKind: "liquid",
          currency: "USD",
          includeInNetWorth: false,
          openingRateE6: 7_200_000,
        }),
      ],
    });
    const { ctx } = capture(who);
    must(
      postStandard(store, ctx, {
        entryId: "usd-in",
        workspaceId: ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "usd",
        categoryKind: "income",
        categoryId: null,
        paymentAccountId: "usd",
        categoryAccountId: "usd-income",
        amountMinor: 10_000,
        exchangeRateE6: 7_200_000,
      }),
    );
    const posted = store.inspect().lines.find((line) => line.accountId === "usd");
    const before = must(calculateAssets(store, who, ws.id));
    const incomeBefore = must(calculateHistoricalActivity(store, who, ws.id, PERIOD));
    const live = { ...FALLBACK_CNY_PER_UNIT_E6, USD: 8_000_000 };
    const after = must(calculateAssets(store, who, ws.id, live));
    const incomeAfter = must(calculateHistoricalActivity(store, who, ws.id, PERIOD));
    const usd = after.accounts.find((row) => row.accountId === "usd");
    expect(posted?.exchangeRateE6).toBe(7_200_000);
    expect(posted?.baseAmountMinor).toBe(72_000);
    expect(usd?.historicalBaseMinor).toBe(72_000);
    expect(usd?.valuationBaseMinor).toBe(80_000);
    expect(before.accounts.find((row) => row.accountId === "usd")?.valuationBaseMinor).toBe(72_000);
    expect(incomeBefore.incomeMinor).toBe(72_000);
    expect(incomeAfter.incomeMinor).toBe(72_000);
    expect(store.inspect().lines.find((line) => line.accountId === "usd")?.baseAmountMinor).toBe(72_000);
    expect(FALLBACK_CNY_PER_UNIT_E6.USD).toBe(7_200_000);
  });
});
