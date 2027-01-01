import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it, vi } from "vitest";
import { openEnv, boot } from "./phase14ScanFixture";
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
  expect(receipt).toMatchObject({ cards: [], financeRead: { rows: [{ label: "现金户", parts: ["5,000.00 CNY", "•••• 1234"] }] } });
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
  expect(await controller.sendMessage("尾号五八零一那张")).toMatchObject({ financeRead: { rows: [{ parts: ["2.58 CNY", "•••• 5801"] }] } });
  expect(seen[1]?.text).not.toMatch(/五八零一|5801/);
  expect(await controller.sendMessage("现金户尾号9999余额")).not.toHaveProperty("financeRead");
  expect(seen[2]?.text).not.toContain("9999");
});

it("grounds duplicate account clarification, two subsequent tails and a combined follow-up", async () => {
  const { gateway, seen } = fixture([
    { queryKind: "balances" },
    { queryKind: "balances", accountRef: "A1" },
    { queryKind: "balances", accountRef: "A1" },
    { queryKind: "balances", accountRef: "A1", secondAccountRef: "A2" },
  ]);
  const { controller, actor, store } = openBooks(undefined, gateway);
  for (const [id, tail, amount] of [["blue-a", "5801", 42198], ["blue-b", "1307", 318693]] as const) {
    must(store.createAccount(actor, account({ id, workspaceId: "ws-p", name: "青禾银行", cardLast4: tail,
      groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: amount, currency: "CNY" })));
  }
  expect(await controller.sendMessage("青禾银行还有多少钱")).not.toHaveProperty("financeRead");
  expect(await controller.sendMessage("尾号五八零一那张")).toMatchObject({ financeRead: { facts: ["分币种合计 421.98 CNY"] } });
  expect(seen[1]?.recentFinanceQuery).toMatchObject({ queryKind: "balances", pendingAccount: true });
  expect(await controller.sendMessage("另一张尾号1307呢")).toMatchObject({ financeRead: { facts: ["分币种合计 3,186.93 CNY"] } });
  expect(await controller.sendMessage("这两张卡合起来呢")).toMatchObject({ financeRead: { facts: ["分币种合计 3,608.91 CNY"] } });
  expect(seen[3]?.recentFinanceQuery).toMatchObject({ accountReferences: ["A1", "A2"] });
  expect(JSON.stringify(seen)).not.toMatch(/青禾银行|5801|1307|42198|318693/);
});

it("advances a relative month across the year boundary and resets category explicitly", async () => {
  const { gateway } = fixture([
    { queryKind: "subscriptions", period: "current_month" },
    { queryKind: "subscriptions", period: "next_month", continuation: "previous" },
    { queryKind: "bills", period: "current_month", categoryTitle: "餐饮" },
    { queryKind: "bills", period: "current_month", categoryScope: "all", continuation: "previous" },
  ]);
  const { actor, controller, store } = openBooks("2026-12-20T08:00:00Z", gateway);
  must(store.saveRecurringRule(actor, rule({ id: "january", name: "一月样本", amountMinor: 12000, nextRunDate: "2027-01-20" })));
  must(store.saveCategory(actor, { id: "food", workspaceId: "ws-p", name: "餐饮", kind: "expense", iconKey: null, archivedAt: null }));
  await controller.sendMessage("本月订阅的计划扣款总额是多少");
  expect(await controller.sendMessage("下一月呢")).toMatchObject({
    financeRead: { source: expect.stringContaining("2027-01-01"), facts: expect.arrayContaining(["期间计划 120.00 CNY"]) },
  });
  expect(await controller.sendMessage("只看这个月餐饮的消费")).toMatchObject({
    financeRead: { source: expect.stringContaining("餐饮") },
  });
  expect(await controller.sendMessage("回到这个月，所有分类一起看")).toMatchObject({
    financeRead: { source: expect.stringContaining("全部分类") },
  });
});

it("redacts each tail in a multi-account request and presents masked identity locally", async () => {
  const { gateway, seen } = fixture([
    { queryKind: "balances", accountRef: "A1", secondAccountRef: "A2" },
    { queryKind: "account_identity", accountRef: "A1" },
  ]);
  const { controller } = openBooks(undefined, gateway);
  expect(await controller.sendMessage("我的两张卡尾号分别是1234和五六七八，合计余额有多少")).toMatchObject({
    financeRead: { facts: ["分币种合计 6,000.00 CNY"],
      rows: expect.arrayContaining([expect.objectContaining({ parts: ["1,000.00 CNY", "•••• 5678"] })]) },
  });
  expect(seen[0]?.text).toContain("A1和A2");
  expect(seen[0]?.text).not.toMatch(/1234|五六七八/);
  expect(await controller.sendMessage("现金户是什么币种")).toMatchObject({
    cards: [], financeRead: { title: "个人账户身份", rows: [{ label: "现金户", parts: ["CNY"] }] },
  });
});

it("retains a verified bill range for a named category even when the model omits the continuation flag", async () => {
  const { gateway } = fixture([
    { queryKind: "bills", period: "previous_month" },
    { queryKind: "bills", month: "2026-11", categoryTitle: "餐饮" },
    { queryKind: "bills", month: "2026-10", categoryTitle: "餐饮" },
  ]);
  const { actor, controller, store } = openBooks("2026-12-20T08:00:00Z", gateway);
  must(store.saveCategory(actor, { id: "food", workspaceId: "ws-p", name: "餐饮", kind: "expense", iconKey: null, archivedAt: null }));
  await controller.sendMessage("上个月账单");
  expect(await controller.sendMessage("再看餐饮")).toMatchObject({
    financeRead: { source: expect.stringContaining("2026-11-01") },
  });
  expect(await controller.sendMessage("还是看餐饮")).not.toHaveProperty("financeRead");
});

it("uses a complete ISO endpoint pair without a redundant model period and rejects a conflicting mode", async () => {
  const dates = { startDate: "2026-12-01", endDate: "2026-12-10" };
  const { gateway } = fixture([
    { queryKind: "bills", ...dates },
    { queryKind: "bills", ...dates, period: "previous_month" },
    { queryKind: "balances", ...dates, scope: "all" },
  ]);
  const { controller } = openBooks("2026-12-20T08:00:00Z", gateway);
  expect(await controller.sendMessage("2026-12-01 到 2026-12-10 消费净额")).toMatchObject({
    financeRead: { source: expect.stringContaining("2026-12-01 至 2026-12-10") },
  });
  expect(await controller.sendMessage("2026-12-01 到 2026-12-10 重算账单")).not.toHaveProperty("financeRead");
  expect(await controller.sendMessage("2026-12-01 到 2026-12-10 看余额")).not.toHaveProperty("financeRead");
});

it.each(["json","native"] as const)("carries only the last balance account into a %s bill follow-up", async mode=>{
  const {gateway}=fixture([{queryKind:"balances",accountRef:"A1"},
    {queryKind:"bills",accountRef:"A1",period:"current_month"},
    {queryKind:"bills",scope:"all",period:"current_month"}],mode);
  const {controller}=openEnv(gateway);
  boot(controller);
  const account = controller.createAccountFromPicker({name:"现金户",last4:"",currency:"CNY",groupKind:"liquid",
    openingBalanceText:"100",includeInNetWorth:true,presetCode:null});
  expect(account.ok).toBe(true);
  await controller.sendMessage("现金户余额");
  expect(await controller.sendMessage("这个月净支出呢？")).toMatchObject({financeRead:{source:expect.stringContaining("现金户")}});
  expect(await controller.sendMessage("那全部账户加起来呢？")).toMatchObject({financeRead:{source:expect.stringContaining("全部账户")}});
});

it.each(["json","native"] as const)("retains only the identical scoped account for a %s period change",async mode=>{
  const {gateway}=fixture([
    {queryKind:"bills",accountRef:"A1",period:"current_month"},
    {queryKind:"bills",accountRef:"A1",period:"previous_month"},
    {queryKind:"bills",continuation:"previous",period:"current_month"},
    {queryKind:"bills",accountRef:"A2",period:"previous_month"},
  ],mode);
  const {controller:c}=openBooks("2026-12-26T08:00:00Z",gateway);
  await c.sendMessage("现金户这个月花了多少");
  const result=await c.sendMessage("那上个月呢？");
  expect(result).toMatchObject({financeRead:{source:expect.stringContaining("2026-11-01")}});
  expect(result).toMatchObject({financeRead:{source:expect.stringContaining("现金户")}});
  expect(await c.sendMessage("再查一下本月")).toMatchObject({financeRead:{source:expect.stringContaining("现金户")}});
  expect(await c.sendMessage("那上个月呢？")).not.toHaveProperty("financeRead");
});
