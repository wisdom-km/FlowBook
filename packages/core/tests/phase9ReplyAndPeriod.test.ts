import { describe, expect, it } from "vitest";
import {
  FALLBACK_CNY_PER_UNIT_E6,
  addMinor,
  buildLedgerDigest,
  calculateAssets,
  ok,
  parseReplyBlocks,
  postRefund,
  postStandard,
  selectionFor,
  shiftPersonalPeriod,
  stripDanglingStars,
  summarizePersonalPeriod,
  personalPeriodShortTitle,
  personalPeriodTitle,
  type PeriodFlow,
  type PersonalPeriodSelection,
} from "../src/index";
import { DAY, PERIOD, account, actor, must, personalBook, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

function flow(patch: Partial<PeriodFlow> & Pick<PeriodFlow, "accrualPeriod" | "entryKind" | "debitBaseMinor">): PeriodFlow {
  return {
    approvalStatus: "posted",
    source: null,
    categoryId: "food",
    categoryKind: "expense",
    ...patch,
  };
}

const FLOWS: readonly PeriodFlow[] = [
  flow({ accrualPeriod: "2026-12", entryKind: "standard", debitBaseMinor: 1_000 }),
  flow({ accrualPeriod: "2026-12", entryKind: "refund", debitBaseMinor: 300 }),
  flow({ accrualPeriod: "2026-12", entryKind: "standard", categoryId: "transit", debitBaseMinor: 300 }),
  flow({ accrualPeriod: "2026-12", entryKind: "standard", categoryId: null, categoryKind: "income", debitBaseMinor: 2_000 }),
  flow({ accrualPeriod: "2026-12", entryKind: "standard", approvalStatus: "voided", debitBaseMinor: 5_000 }),
  flow({ accrualPeriod: "2026-12", entryKind: "void", debitBaseMinor: 700 }),
  flow({ accrualPeriod: "2026-12", entryKind: "transfer", categoryKind: null, debitBaseMinor: 9_000 }),
  flow({ accrualPeriod: "2026-12", entryKind: "lending", categoryKind: null, debitBaseMinor: 4_000 }),
  flow({ accrualPeriod: "2026-12", entryKind: "borrowing", categoryKind: null, debitBaseMinor: 2_500 }),
  flow({ accrualPeriod: "2026-12", entryKind: "standard", source: "bad_debt", debitBaseMinor: 800 }),
  flow({ accrualPeriod: "2026-11", entryKind: "standard", debitBaseMinor: 900 }),
  flow({ accrualPeriod: "2026-01", entryKind: "standard", debitBaseMinor: 400 }),
  flow({ accrualPeriod: "2026-03", entryKind: "standard", categoryId: "travel", debitBaseMinor: 250 }),
];

function pick(mode: PersonalPeriodSelection["mode"], year: number, month: number, quarter: number): PersonalPeriodSelection {
  return { mode, year, month, quarter };
}

describe("phase 9 reply format and personal period", () => {
  it("merges blank lines and reads loaf list, callout, and short heading marks", () => {
    const blocks = parseReplyBlocks(
      [
        "",
        "",
        "**本月结论**",
        "",
        "",
        "- 甲",
        "· 乙",
        "• 丙",
        "* 丁",
        "",
        "1. 第一步",
        "2、第二步",
        "3) 第三步：细项",
        "1. 步骤：",
        "",
        "> 底部提醒",
        "＞ 全角提醒",
        "提示:注意",
        "提示：不要改数字",
        "",
        "短标题：",
        "## 二级",
        "这行文字已经超过十六字符所以是正文：",
        "---",
        "",
      ].join("\n"),
    );
    expect(blocks.map((block) => block.kind)).toEqual([
      "heading",
      "spacer",
      "ul",
      "spacer",
      "ol",
      "spacer",
      "callout",
      "callout",
      "callout",
      "callout",
      "spacer",
      "heading",
      "heading",
      "paragraph",
      "divider",
    ]);
    expect(blocks[0]).toEqual({ kind: "heading", text: "本月结论" });
    expect(blocks[2]).toEqual({ kind: "ul", items: ["甲", "乙", "丙", "丁"] });
    expect(blocks[4]).toEqual({
      kind: "ol",
      items: [
        { number: "1", text: "第一步" },
        { number: "2", text: "第二步" },
        { number: "3", text: "第三步：细项" },
        { number: "1", text: "步骤：" },
      ],
    });
    expect(parseReplyBlocks("***")).toEqual([{ kind: "divider" }]);
    expect(parseReplyBlocks("1. 甲\n\n2. 乙").filter((block) => block.kind === "ol")).toEqual([
      { kind: "ol", items: [{ number: "1", text: "甲" }] },
      { kind: "ol", items: [{ number: "2", text: "乙" }] },
    ]);
    expect(blocks[6]).toEqual({ kind: "callout", text: "底部提醒" });
    expect(blocks[9]).toEqual({ kind: "callout", text: "不要改数字" });
    expect(blocks[11]).toEqual({ kind: "heading", text: "短标题：" });
    expect(blocks[12]).toEqual({ kind: "heading", text: "二级" });
    expect(stripDanglingStars("结论 **")).toBe("结论 ");
    expect(stripDanglingStars("已经 **闭合** 尾部*")).toBe("已经 **闭合** 尾部");
    expect(stripDanglingStars("开始 **未闭合")).toBe("开始 未闭合");
    expect(stripDanglingStars("文字***")).toBe("文字");
  });

  it("summarizes month, quarter, year, and custom month without voids, transfers, or lending", () => {
    const month = summarizePersonalPeriod(FLOWS, pick("month", 2026, 12, 4));
    expect(month.expenseMinor).toBe(1_300);
    expect(month.netExpenseMinor).toBe(1_000);
    expect(month.incomeMinor).toBe(2_000);
    expect(month.categories).toEqual([
      { categoryId: "food", amountMinor: 700, shareBps: 7_000, percent: 70 },
      { categoryId: "transit", amountMinor: 300, shareBps: 3_000, percent: 30 },
    ]);
    const quarter = summarizePersonalPeriod(FLOWS, pick("quarter", 2026, 10, 4));
    expect(quarter.expenseMinor).toBe(2_200);
    expect(quarter.netExpenseMinor).toBe(1_900);
    expect(quarter.incomeMinor).toBe(2_000);
    expect(quarter.categories.map((row) => row.categoryId)).toEqual(["food", "transit"]);
    expect(quarter.categories[0]).toMatchObject({ amountMinor: 1_600, shareBps: 8_421, percent: 84 });
    expect(quarter.categories[1]).toMatchObject({ amountMinor: 300, shareBps: 1_579, percent: 16 });
    const year = summarizePersonalPeriod(FLOWS, pick("year", 2026, 1, 1));
    expect(year.expenseMinor).toBe(2_850);
    expect(year.netExpenseMinor).toBe(2_550);
    expect(year.categories.map((row) => [row.categoryId, row.amountMinor, row.percent, row.shareBps])).toEqual([
      ["food", 2_000, 78, 7_843],
      ["transit", 300, 12, 1_176],
      ["travel", 250, 10, 980],
    ]);
    const custom = summarizePersonalPeriod(FLOWS, pick("custom_month", 2026, 3, 1));
    expect(custom.expenseMinor).toBe(250);
    expect(custom.netExpenseMinor).toBe(250);
    expect(custom.incomeMinor).toBe(0);
    expect(custom.categories).toEqual([{ categoryId: "travel", amountMinor: 250, shareBps: 10_000, percent: 100 }]);
    const today = selectionFor("2026-12-23", "month");
    expect(today).toEqual({ mode: "month", year: 2026, month: 12, quarter: 4 });
    expect(personalPeriodTitle(today)).toBe("2026年12月");
    expect(personalPeriodShortTitle(today)).toBe("12月");
    expect(personalPeriodTitle({ ...today, mode: "quarter" })).toBe("2026年 Q4");
    expect(personalPeriodShortTitle({ ...today, mode: "quarter" })).toBe("Q4");
    expect(personalPeriodTitle({ ...today, mode: "year" })).toBe("2026年");
    expect(personalPeriodShortTitle({ ...today, mode: "custom_month" })).toBe("2026年12月");
    expect(shiftPersonalPeriod(today, -1)).toMatchObject({ year: 2026, month: 11, quarter: 4 });
    expect(shiftPersonalPeriod(pick("quarter", 2026, 1, 1), -1)).toMatchObject({ year: 2025, quarter: 4, month: 10 });
    expect(shiftPersonalPeriod(pick("year", 2026, 12, 4), 1).year).toBe(2027);
  });

  it("keeps digest net worth on the asset live-rate path and prints category, holdings, and recent flows", () => {
    const ws = workspace("ws-p", "personal", "CNY");
    const who = actor("owner", [ws.id]);
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({ id: "cash", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 20_000 }),
        account({ id: "usd", workspaceId: ws.id, groupKind: "liquid", currency: "USD", openingBalanceMinor: 10_000 }),
        account({ id: "spend", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
      ],
    });
    const book = personalBook();
    must(
      postStandard(store, { ...book.ctx, actor: who }, {
        entryId: "lunch",
        workspaceId: ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "午饭",
        categoryKind: "expense",
        categoryId: "food",
        paymentAccountId: "cash",
        categoryAccountId: "spend",
        amountMinor: 1_400,
      }),
    );
    const rates = { ...FALLBACK_CNY_PER_UNIT_E6, USD: 8_000_000 };
    const input = {
      store,
      actor: who,
      workspaceId: ws.id,
      accrualPeriod: PERIOD,
      categoryNames: { food: "餐饮" },
      rules: [],
      calendar: {
        year: 2026,
        month: 12,
        workspaceType: "personal" as const,
        filter: "all" as const,
        rules: [],
        cards: [],
        agreements: [],
      },
      history: [],
      userText: "这个月怎么样",
    };
    const packet = must(buildLedgerDigest({ ...input, liveRates: rates }));
    const liveAssets = must(calculateAssets(store, who, ws.id, rates));
    const fallbackAssets = must(calculateAssets(store, who, ws.id));
    expect(packet.facts.netWorthMinor).toBe(liveAssets.netWorthMinor);
    expect(packet.facts.netWorthMinor).not.toBe(fallbackAssets.netWorthMinor);
    expect(packet.facts.expenseByCategory).toEqual([{ categoryId: "food", categoryName: "餐饮", amountMinor: 1_400 }]);
    expect(packet.facts.holdingsByCurrency.map((row) => row.currency)).toEqual(["CNY", "USD"]);
    expect(packet.facts.recentFlows[0]).toMatchObject({
      txDate: DAY,
      entryKind: "standard",
      categoryName: "餐饮",
      currency: "CNY",
      accountName: "cash",
      description: "午饭",
    });
    expect(packet.facts.recentFlows[0]?.accountName).not.toBe("spend");
    const text = packet.messages[1]?.content ?? "";
    expect(text).toContain("expense_by_category:");
    expect(text).toContain("餐饮=CNY 14.00");
    expect(text).toContain("holdings_by_currency:");
    expect(text).toContain("USD native=USD 100.00");
    expect(text).toContain("recent_flows:");
    expect(text).toContain("2026-12-23 standard 餐饮 CNY 14.00 cash 午饭");
    expect(text).not.toContain("1400");
    expect(text).not.toContain("8000000");
  });

  it("negates a liability holding and keeps the signed sum on net worth", () => {
    const ws = workspace("ws-h", "personal", "CNY");
    const who = actor("owner", [ws.id]);
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({ id: "cash", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 30_000 }),
        account({ id: "debt", workspaceId: ws.id, groupKind: "liability", currency: "USD", openingBalanceMinor: 2_000 }),
      ],
    });
    const rates = { ...FALLBACK_CNY_PER_UNIT_E6, USD: 7_000_000 };
    const packet = must(buildLedgerDigest({
      store,
      actor: who,
      workspaceId: ws.id,
      liveRates: rates,
      rules: [],
      calendar: {
        year: 2026,
        month: 12,
        workspaceType: "personal",
        filter: "all",
        rules: [],
        cards: [],
        agreements: [],
      },
      history: [],
      userText: "净资产",
    }));
    const assets = must(calculateAssets(store, who, ws.id, rates));
    const usd = packet.facts.holdingsByCurrency.find((row) => row.currency === "USD");
    expect(packet.facts.holdingsByCurrency.map((row) => row.currency)).toEqual(["CNY", "USD"]);
    expect(packet.facts.holdingsByCurrency[0]?.nativeMinor).toBe(30_000);
    expect(usd?.nativeMinor).toBe(-2_000);
    expect(usd?.baseMinor).toBeLessThan(0);
    let signed = 0;
    for (const row of packet.facts.holdingsByCurrency) {
      signed = addMinor(signed, row.baseMinor);
    }
    expect(signed).toBe(assets.netWorthMinor);
    expect(signed).toBe(packet.facts.netWorthMinor);
  });

  it("applies a refund to the original entry's current category", () => {
    const book = personalBook(20_000);
    must(postStandard(book.store, book.ctx, {
      entryId: "spend-1",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "午饭",
      categoryKind: "expense",
      categoryId: "food",
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 10_000,
    }));
    must(postRefund(book.store, book.ctx, {
      entryId: "refund-1",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "退回",
      cashAccountId: "cash",
      principalAccountId: "spend",
      originalEntryId: "spend-1",
      amountMinor: 2_500,
    }));
    must(book.store.runInTransaction((tx) => {
      const listed = tx.listEntries(book.ctx.actor, book.ws.id);
      if (!listed.ok) {
        return listed;
      }
      const original = listed.value.find((entry) => entry.id === "spend-1");
      if (original === undefined) {
        throw new Error("missing original");
      }
      tx.updateEntry({ ...original, categoryId: "transit" });
      return ok(original.id);
    }));
    const packet = must(buildLedgerDigest({
      store: book.store,
      actor: book.ctx.actor,
      workspaceId: book.ws.id,
      accrualPeriod: PERIOD,
      categoryNames: { food: "餐饮", transit: "交通" },
      rules: [],
      calendar: {
        year: 2026,
        month: 12,
        workspaceType: "personal",
        filter: "all",
        rules: [],
        cards: [],
        agreements: [],
      },
      history: [],
      userText: "分类变了",
    }));
    expect(packet.facts.expenseByCategory).toEqual([{ categoryId: "transit", categoryName: "交通", amountMinor: 7_500 }]);
  });
});
