import { expect, it } from "vitest";
import { err, domainError, type AiGatewayPort } from "@flowbook/core";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";

const offline: AiGatewayPort = {
  async streamChat() { return err(domainError("gateway_failed", "offline fixture")); },
  async extractVision() { return err(domainError("gateway_failed", "offline fixture")); },
  async testModelConnection() { return err(domainError("gateway_failed", "offline fixture")); },
};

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
