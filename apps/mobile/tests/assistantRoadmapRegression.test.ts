import { expect, it } from "vitest";
import { err, domainError, type AiGatewayPort } from "@flowbook/core";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";

const offline: AiGatewayPort = {
  async streamChat() { return err(domainError("gateway_failed", "offline fixture")); },
  async extractVision() { return err(domainError("gateway_failed", "offline fixture")); },
  async testModelConnection() { return err(domainError("gateway_failed", "offline fixture")); },
};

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
