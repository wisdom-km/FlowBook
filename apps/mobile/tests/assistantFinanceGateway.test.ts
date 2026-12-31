import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it, vi } from "vitest";
import { account, must, mustPost, openBooks, rule, yes } from "./dailyBooksFixture";

function fixture(queries: readonly object[], mode: "json" | "native" = "json") {
  let index = 0;
  const seen: Parameters<NonNullable<AiGatewayPort["proposeAssistantTool"]>>[0][] = [];
  const fail = () => err(domainError("gateway_failed", "fixture"));
  const gateway: AiGatewayPort = {
    async streamChat() { return fail(); },
    async testModelConnection() { return fail(); },
    async extractVision() { return fail(); },
    async *proposeAssistantTool(request) {
      seen.push(request);
      const query = { ...queries[index++], source: request.text };
      yield { type: "start", transport: mode, ...(mode === "native" ? { name: "finance.read" } : {}) };
      yield { type: "chunk", index: 0, text: JSON.stringify(mode === "native" ? query : { name: "finance.read", arguments: query }) };
      yield { type: "complete" };
    },
  };
  return { gateway, seen };
}

it.each(["json", "native"] as const)("reads an exact local account on the first %s reply and keeps numbers outside chat text", async mode => {
  const { gateway, seen } = fixture([{ queryKind: "balances", accountRef: "A1" }], mode);
  const { controller } = openBooks("2026-12-31T08:00:00Z", gateway);
  const receipt = await controller.sendMessage("现金户余额");
  expect(receipt).toMatchObject({ cards: [], financeRead: { rows: [{ label: "现金户", parts: ["5,000.00 CNY"] }] } });
  expect(seen[0]?.text).not.toContain("现金户");
  expect(seen[0]?.accountReferences).toEqual(["A1"]);
  expect("text" in receipt && receipt.text).not.toContain("5,000");
  controller.setPrivacyHidden(true);
  expect(controller.messages().find(row => row.role === "assistant")?.financeRead).toBeUndefined();
});

it("carries the scoped bill query through a previous month and accepts an explicit month override", async () => {
  vi.stubEnv("TZ", "Asia/Shanghai");
  try {
    const { gateway, seen } = fixture([
      { queryKind: "bills", period: "current_month" },
      { queryKind: "bills", period: "previous_month", continuation: "previous" },
      { queryKind: "bills", period: "previous_month", month: "2026-12", periodSource: "十二月", continuation: "previous" },
    ]);
    const { controller, store, actor } = openBooks("2026-12-31T12:00:00Z", gateway);
    must(store.saveCategory(actor, { id: "travel", workspaceId: "ws-p", name: "交通", kind: "expense", iconKey: null, archivedAt: null }));
    for (const [date, amount, description] of [["2026-11-30", "50.31", "十一月样本"], ["2026-12-01", "79.99", "十二月样本"]] as const) {
      mustPost(controller.postEntryForm({
        kind: "expense", txDate: date, description, amountText: amount, paymentAccountId: "cash", otherAccountId: "spend",
      }));
    }
    const result = await controller.sendMessage("这个月花了多少");
    expect(result).toMatchObject({ financeRead: { facts: expect.arrayContaining(["净支出 79.99 CNY"]) } });
    const follow = await controller.sendMessage("那上个月呢");
    expect(seen[1]?.recentFinanceQuery).toMatchObject({ queryKind: "bills" });
    expect(follow).toMatchObject({ financeRead: { facts: expect.arrayContaining(["净支出 50.31 CNY"]) } });
    const override = await controller.sendMessage("回到十二月，只看刚才的账本");
    expect(override).toMatchObject({ financeRead: { facts: expect.arrayContaining(["净支出 79.99 CNY"]) } });
    expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(2);
  } finally { vi.unstubAllEnvs(); }
});

it("reads subscription estimates with no writes and supports a one-year follow-up", async () => {
  const { gateway } = fixture([
    { queryKind: "subscriptions", period: "current_month" },
    { queryKind: "subscriptions", period: "current_year", continuation: "previous" },
  ]);
  const { controller, store, actor } = openBooks("2026-12-31T08:00:00Z", gateway);
  must(store.saveRecurringRule(actor, rule({ id: "monthly", name: "月付软件", amountMinor: 1999, nextRunDate: "2027-01-31" })));
  must(store.saveRecurringRule(actor, rule({ id: "yearly", name: "年付软件", amountMinor: 10001, nextRunDate: "2027-02-01",
    billingCycle: "yearly", autoRenew: false })));
  expect(await controller.sendMessage("订阅每月大概多少钱")).toMatchObject({ financeRead: { rows: expect.any(Array),
    facts: expect.arrayContaining([expect.stringContaining("28.32 CNY")]) } });
  expect(await controller.sendMessage("一年合计呢")).toMatchObject({
    financeRead: { facts: expect.arrayContaining([expect.stringContaining("339.89 CNY")]) },
  });
  expect(must(store.listEntries(actor, "ws-p"))).toEqual([]);
});

it("does not reuse a foreign reference or a previous query after switching ledger", async () => {
  const { gateway } = fixture([{ queryKind: "balances", accountRef: "A2" }]);
  const { controller } = openBooks(undefined, gateway);
  expect(await controller.sendMessage("现金户余额")).not.toHaveProperty("financeRead");
  yes(controller.requestSwitch("ws-c"));
  yes(controller.confirmSwitch());
  expect(controller.messages().some(row => row.financeRead)).toBe(false);
});

it("requires explicit account evidence and never widens an omitted account filter", async () => {
  const { gateway } = fixture([
    { queryKind: "bills" },
    { queryKind: "bills", accountRef: "A1" },
    { queryKind: "bills", accountRef: "A1" },
  ]);
  const { controller } = openBooks(undefined, gateway);
  expect(await controller.sendMessage("只看现金户的账单")).not.toHaveProperty("financeRead");
  await controller.sendMessage("只看现金户的账单");
  expect(await controller.sendMessage("想看餐饮账单")).not.toHaveProperty("financeRead");
});

it("accepts consistent date redundancy and invalidates continuation after conflicting evidence", async () => {
  const { gateway } = fixture([
    { queryKind: "bills", period: "previous_month", month: "2026-11", periodSource: "上个月" },
    { queryKind: "bills", period: "range", month: "2026-12", continuation: "previous" },
    { queryKind: "bills", month: "2026-11", periodSource: "十一月", continuation: "previous" },
    { queryKind: "bills", continuation: "previous" },
  ]);
  const { controller } = openBooks("2026-12-20T08:00:00Z", gateway);
  expect(await controller.sendMessage("上个月花多少")).toMatchObject({ financeRead: { source: expect.stringContaining("2026-11-01") } });
  expect(await controller.sendMessage("回到十二月，只看账单")).toMatchObject({ financeRead: { source: expect.stringContaining("2026-12-01") } });
  expect(await controller.sendMessage("十一月和十二月都想知道")).not.toHaveProperty("financeRead");
  expect(await controller.sendMessage("那这一项呢")).not.toHaveProperty("financeRead");
});

it("keeps duplicate account names ambiguous and resolves a unique spoken tail locally", async () => {
  const { gateway, seen } = fixture([
    { queryKind: "balances", accountRef: "A1" },
    { queryKind: "balances", accountRef: "A1" },
    { queryKind: "balances", accountRef: "A1" },
  ]);
  const { controller, actor, store } = openBooks(undefined, gateway);
  for (const [id, tail] of [["other-cash", "5801"], ["other-company", "9999"]]) {
    must(store.createAccount(actor, account({ id: id!, workspaceId: id === "other-cash" ? "ws-p" : "ws-c",
      name: "现金户", cardLast4: tail, groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 258, currency: "CNY" })));
  }
  expect(await controller.sendMessage("现金户余额")).not.toHaveProperty("financeRead");
  expect(await controller.sendMessage("尾号五八零一那张")).toMatchObject({ financeRead: { rows: [{ parts: ["2.58 CNY"] }] } });
  expect(seen[1]?.text).not.toMatch(/五八零一|5801/);
  expect(await controller.sendMessage("现金户尾号9999余额")).not.toHaveProperty("financeRead");
  expect(seen[2]?.text).not.toContain("9999");
});
