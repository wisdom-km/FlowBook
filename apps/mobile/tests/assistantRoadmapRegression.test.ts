import { expect, it } from "vitest";
import { err, domainError, type AiGatewayPort } from "@flowbook/core";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";
import { testGateway } from "../src/composition/testSpacePorts";

const offline: AiGatewayPort = {
  async streamChat() { return err(domainError("gateway_failed", "offline fixture")); },
  async extractVision() { return err(domainError("gateway_failed", "offline fixture")); },
  async testModelConnection() { return err(domainError("gateway_failed", "offline fixture")); },
};

it("preserves withdrawal and surrounding words, hides identifiers, and keeps explicit reminders local", async () => {
  const requests: string[] = [];
  const { controller } = openEnv({
    ...offline,
    async *proposeAssistantTool(request) {
      requests.push(request.text);
      if (/不要|别查|算了|不查/.test(request.text)) {
        yield { type: "start", transport: "json" };
        yield { type: "chunk", index: 0, text: '{"kind":"none","text":"理解为撤回。"}' };
        yield { type: "complete" };
        return;
      }
      yield { type: "start", transport: "native", name: "account.lookup" };
      yield { type: "chunk", index: 0, text: '{"reference":"A1","source":"A1"}' };
      yield { type: "complete" };
    },
  });
  boot(controller);
  const denied = await controller.sendMessage("不要查询微信零钱账户");
  expect(denied).toMatchObject({ cards: [] });
  expect("text" in denied && denied.text).not.toContain("· CNY");
  await controller.sendMessage("帮我看看微信零钱账户，别查了");
  await controller.sendMessage("帮我看看微信零钱账户，算了");
  await controller.sendMessage("帮我看看微信零钱账户，还是不查了");
  await controller.sendMessage("帮我看看微信零钱账户，我的意思是算了");
  expect(requests).toEqual([
    "不要查询A1账户", "帮我看看A1账户，别查了", "帮我看看A1账户，算了",
    "帮我看看A1账户，还是不查了", "帮我看看A1账户，我的意思是算了",
  ]);
  requests.length = 0;
  await controller.sendMessage("明天早上九点提醒我检查微信零钱账户");
  expect(controller.localReminders("2026-12")).toHaveLength(1);
  expect(requests).toEqual([]);
  await expect(controller.sendMessage("帮我看看微信零钱账户，我的邮箱是alice@example.invalid"))
    .resolves.toMatchObject({ text: "请确认是否读取本机账户。" });
  expect(requests).toEqual(["帮我看看A1账户，我的邮箱是【隐私1】"]);
});

it.each(["看看我这个月花了多少钱", "查一下上周的支出"])("lets the semantic model reply to spending questions without a second request: %s", async text => {
  let toolRequests = 0;
  let chatRequests = 0;
  const { controller } = openEnv({
    ...offline,
    async *proposeAssistantTool(request) {
      toolRequests++;
      expect(request.text).toBe(text);
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: '{"kind":"answer","text":"请查看账务中的对应日期。"}' };
      yield { type: "complete" };
    },
    async streamChat() { chatRequests++; return err(domainError("gateway_failed", "fixture")); },
  });
  boot(controller);
  await expect(controller.sendMessage(text)).resolves.toMatchObject({ text: "这次没有执行操作。" });
  expect(toolRequests).toBe(1);
  expect(chatRequests).toBe(0);
});

it("only confirms a simulated write once through its bound card and invalidates on switch", async () => {
  const { controller } = openEnv(offline, { assistantToolPilot: true });
  const { personalId, companyId } = boot(controller);
  const reply = await controller.sendMessage("模拟记账 12.50 元");
  if (!("cards" in reply)) throw new Error("simulation card missing");
  const card = reply.cards[0]!;
  expect(card.simulation).toBe("pending");
  await controller.sendMessage("好");
  expect(controller.messages().flatMap(turn => turn.cards).find(row => row.id === card.id)?.simulation).toBe("pending");
  expect(controller.resolveAssistantSimulation(card.id, "confirm")).toBe("confirmed");
  expect(controller.resolveAssistantSimulation(card.id, "confirm")).toBe("confirmed");
  expect(controller.resolveAssistantSimulation(card.id, "cancel")).toBe("confirmed");
  const stale = await controller.sendMessage("模拟记账 20 元");
  if (!("cards" in stale)) throw new Error("simulation card missing");
  switchTo(controller, companyId);
  switchTo(controller, personalId);
  expect(controller.resolveAssistantSimulation(stale.cards[0]!.id, "confirm")).toBe("expired");
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("keeps the tool pilot in the personal book and leaves the legacy route available", async () => {
  const { controller } = openEnv(offline);
  const { companyId } = boot(controller);
  await expect(controller.sendMessage("查询账户 微信零钱")).resolves.toMatchObject({ text: "微信零钱 · CNY · 当前个人账本", cards: [] });
  const reply = await controller.sendMessage("模拟记账 8 元");
  if (!("cards" in reply)) throw new Error("simulation card missing");
  expect(controller.resolveAssistantSimulation(reply.cards[0]!.id, "cancel")).toBe("cancelled");
  expect(controller.resolveAssistantSimulation(reply.cards[0]!.id, "confirm")).toBe("cancelled");
  switchTo(controller, companyId);
  await expect(controller.sendMessage("模拟记账 8 元")).resolves.toMatchObject({ cards: [] });
  const disabled = openEnv(offline, { assistantToolPilot: false }).controller;
  boot(disabled);
  await expect(disabled.sendMessage("模拟记账 8 元")).resolves.toMatchObject({ cards: [] });
});

it.each(["native", "json"] as const)("executes a fragmented %s proposal from the synthetic gateway", async transport => {
  const { controller } = openEnv({
    ...offline,
    async *proposeAssistantTool(request) {
      expect(request.text).toContain("A1");
      expect(request.text).not.toContain("微信零钱");
      yield { type: "start", transport, name: "account.lookup" };
      const body = transport === "native" ? '{"reference":"A1","source":"A1"}' : '{"name":"account.lookup","arguments":{"reference":"A1","source":"A1"}}';
      yield { type: "chunk", index: 0, text: body.slice(0, 9) };
      yield { type: "chunk", index: 1, text: body.slice(9) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await expect(controller.sendMessage("能帮我看看微信零钱这个账户吗")).resolves.toMatchObject({
    text: "请确认是否读取本机账户。", cards: [expect.objectContaining({ toolKind: "account", simulation: "pending" })],
  });
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("routes a non-template simulation through the synthetic adapter to the same confirmation card", async () => {
  const { controller } = openEnv(testGateway);
  boot(controller);
  const reply = await controller.sendMessage("帮我演练一笔 17.50 元的记账");
  if (!("cards" in reply)) throw new Error("simulation card missing");
  expect(reply.cards).toHaveLength(1);
  expect(reply.cards[0]).toMatchObject({ simulation: "pending" });
  expect(reply.cards[0]?.amountLabel).toContain("17.50");
  expect(controller.resolveAssistantSimulation(reply.cards[0]!.id, "confirm")).toBe("confirmed");
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it.each(["interrupt", "duplicate", "foreign-reference"] as const)("refuses a %s gateway proposal without writes", async variant => {
  const { controller } = openEnv({
    ...offline,
    async *proposeAssistantTool() {
      yield { type: "start", transport: "native", name: "account.lookup" };
      yield { type: "chunk", index: 0, text: variant === "foreign-reference" ? '{"reference":"A99","source":"A1"}' : '{"reference":"A1","source":"A1"}' };
      if (variant === "interrupt") return;
      if (variant === "duplicate") yield { type: "chunk", index: 0, text: '{"reference":"A1","source":"A1"}' };
      yield { type: "complete" };
    },
  });
  boot(controller);
  const reply = await controller.sendMessage("能帮我看看微信零钱这个账户吗");
  expect(reply).toMatchObject({ cards: [] });
  expect("text" in reply && reply.text).not.toContain("· CNY");
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("refuses to call a tool gateway when privacy mode is on", async () => {
  let requests = 0;
  const { controller } = openEnv({
    ...offline,
    async *proposeAssistantTool() { requests++; },
  });
  boot(controller);
  controller.setPrivacyHidden(true);
  await expect(controller.sendMessage("能帮我看看微信零钱这个账户吗")).resolves.toMatchObject({ text: "隐私模式已开启，请到账户页面查看。" });
  expect(requests).toBe(0);
});

it("drops a proposal returned after a switch away and back to the original book", async () => {
  let arrived!: () => void;
  let release!: () => void;
  const started = new Promise<void>(resolve => { arrived = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  const { controller } = openEnv({
    ...offline,
    async *proposeAssistantTool() {
      arrived();
      await held;
      yield { type: "start", transport: "native", name: "account.lookup" };
      yield { type: "chunk", index: 0, text: '{"reference":"A1","source":"A1"}' };
      yield { type: "complete" };
    },
  });
  const { personalId, companyId } = boot(controller);
  const pending = controller.sendMessage("能帮我看看微信零钱这个账户吗");
  await started;
  switchTo(controller, companyId);
  switchTo(controller, personalId);
  release();
  await expect(pending).resolves.toMatchObject({ text: "当前状态已变化，请重新发起操作。", cards: [] });
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it.each([
  ["提醒我明天早上八点查看grok 4.8是否发布", "08:00", "查看grok 4.8是否发布"],
  ["听我明天早上9点查看Grok订阅的100美金是否到账", "09:00", "查看Grok订阅的100美金是否到账"],
  ["明天下午三点提醒我核对款项", "15:00", "核对款项"],
])("keeps confirmed local reminder behavior under the evolving judge", async (text, time, title) => {
  const { controller } = openEnv(offline);
  boot(controller);
  await controller.sendMessage(text);
  const before = controller.localReminders("2026-12");
  expect(before).toHaveLength(1);
  expect(before[0]).toMatchObject({ date: "2026-12-27", time, title });
  await controller.sendMessage(text);
  expect(controller.localReminders("2026-12")).toEqual(before);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("distinguishes an unchanged reminder from a same-ID revision and checks both books", async () => {
  const { controller } = openEnv(offline);
  const { personalId, companyId } = boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const original = controller.localReminders("2026-12")[0]!;
  expect(original).toMatchObject({ time: "09:00", revision: 1 });
  switchTo(controller, companyId);
  await controller.sendMessage("撤销刚才的提醒");
  expect(controller.localReminders("2026-12")).toEqual([]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
  switchTo(controller, personalId);
  expect(controller.localReminders("2026-12")).toEqual([original]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
  await expect(controller.saveReminder({ ...original, time: "15:00" })).resolves.toMatchObject({ ok: true, id: original.id });
  expect(controller.localReminders("2026-12")).toEqual([{ ...original, time: "15:00", revision: 2 }]);
});
