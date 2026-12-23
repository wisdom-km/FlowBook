import { describe, expect, it } from "vitest";
import { calculateAssets, setIncludeInNetWorth } from "../src/index";
import { NOW, account, actor, capture, must, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

describe("net worth switch", () => {
  it("drops an account from net worth without changing its balance (AC-08)", () => {
    const ws = workspace("ws-p", "personal", "CNY");
    const who = actor("owner", [ws.id]);
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({ id: "cash", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 80_000 }),
        account({
          id: "old",
          workspaceId: ws.id,
          groupKind: "liquid",
          currency: "CNY",
          openingBalanceMinor: 1_000,
          archivedAt: NOW,
        }),
      ],
    });
    const { ctx } = capture(who);
    expect(must(calculateAssets(store, who, ws.id)).netWorthMinor).toBe(81_000);
    const linesBefore = store.inspect().lines.length;
    must(setIncludeInNetWorth(store, ctx, "cash", false));
    const after = must(calculateAssets(store, who, ws.id));
    const cash = after.accounts.find((row) => row.accountId === "cash");
    expect(after.netWorthMinor).toBe(1_000);
    expect(cash?.included).toBe(false);
    expect(cash?.nativeMinor).toBe(80_000);
    expect(store.inspect().accounts.find((item) => item.id === "cash")?.openingBalanceMinor).toBe(80_000);
    expect(store.inspect().lines).toHaveLength(linesBefore);
    expect(after.accounts.find((row) => row.accountId === "old")?.included).toBe(true);
  });
});
