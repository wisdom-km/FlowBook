import { describe, expect, it } from "vitest";
import { convertMinor, inferExchangeRateE6, postStandard } from "../src/index";
import { MemoryLedgerStore } from "./memoryLedgerStore";
import { DAY, PERIOD, account, actor, capture, must, workspace } from "./ledgerFixture";

describe("actual settlement rate", () => {
  it("infers and locks the real HKD per USD rate from the actual debit (AC-04)", () => {
    expect(must(inferExchangeRateE6(1_000, "USD", 7_850, "HKD"))).toBe(7_850_000);
    expect(convertMinor(1_000, 7_850_000, "USD", "HKD")).toBe(7_850);
    const ws = workspace("ws-hk", "personal", "HKD");
    const who = actor("owner", [ws.id]);
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({
          id: "hkd",
          workspaceId: ws.id,
          groupKind: "liquid",
          currency: "HKD",
          openingBalanceMinor: 100_000,
          openingRateE6: 1_000_000,
        }),
        account({
          id: "usd-spend",
          workspaceId: ws.id,
          groupKind: "liquid",
          currency: "USD",
          includeInNetWorth: false,
          openingRateE6: 7_850_000,
        }),
      ],
    });
    const { ctx } = capture(who);
    must(
      postStandard(store, ctx, {
        entryId: "fx-spend",
        workspaceId: ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "usd card",
        categoryKind: "expense",
        categoryId: null,
        paymentAccountId: "hkd",
        categoryAccountId: "usd-spend",
        amountMinor: 1_000,
        settledAmountMinor: 7_850,
      }),
    );
    const usd = store.inspect().lines.find((line) => line.accountId === "usd-spend");
    const hkd = store.inspect().lines.find((line) => line.accountId === "hkd");
    expect(usd?.amountMinor).toBe(1_000);
    expect(usd?.exchangeRateE6).toBe(7_850_000);
    expect(usd?.baseAmountMinor).toBe(7_850);
    expect(hkd?.amountMinor).toBe(7_850);
    expect(hkd?.exchangeRateE6).toBe(1_000_000);
    expect(hkd?.baseAmountMinor).toBe(7_850);
  });
});
