import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";

let outgoing = 0;
const offline: AiGatewayPort = {
  async streamChat() { outgoing++; return err(domainError("gateway_failed", "unused")); },
  async extractVision() { return err(domainError("gateway_failed", "unused")); },
  async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
};

it("saves the explicit reminder locally without posting or calling an AI gateway", async () => {
  outgoing = 0;
  const {controller} = openEnv(offline);
  const {personalId, companyId} = boot(controller);
  const reply = await controller.sendMessage("提醒我明天下午三点订阅grok 100美金档位");
  if (!("cards" in reply)) throw new Error("no assistant response");
  expect(reply.cards).toEqual([]);
  expect(controller.localReminders("2026-12")[0]).toMatchObject({ date: "2026-12-27", time: "15:00", title: "订阅grok 100美金档位" });
  expect(outgoing).toBe(0);
  await controller.sendMessage("提醒我明天下午三点订阅grok 100美金档位");
  expect(controller.localReminders("2026-12")).toHaveLength(1);
  switchTo(controller, companyId);
  expect(controller.localReminders("2026-12")).toEqual([]);
  switchTo(controller, personalId);
  expect(controller.localReminders("2026-12")).toHaveLength(1);
  expect(controller.localReminders("2026-12")[0]).toMatchObject({ category: "reminder" });
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("persists edits with a revision and cancels only the authorized current reminder", async () => {
  let synced = 0;
  const {controller} = openEnv(offline, { reminderAlarms: {
    async reconcile() { synced++; return "blocked"; },
    async exactSettings() {}, async allowNotifications() {},
  } });
  const {personalId, companyId} = boot(controller);
  const saved = await controller.saveReminder({ title: "合成提醒", date: "2026-12-27", time: "15:20", workspaceId: personalId });
  expect(saved).toMatchObject({ ok: true, status: "blocked" });
  const initial = controller.localReminders("2026-12")[0];
  if (!initial) throw new Error("missing saved reminder");
  expect(await controller.saveReminder({ ...initial, time: "16:20" })).toMatchObject({ ok: true });
  expect(await controller.cancelReminder(initial)).toMatchObject({ ok: false });
  switchTo(controller, companyId);
  expect(controller.localReminders("2026-12")).toEqual([]);
  switchTo(controller, personalId);
  const edited = controller.localReminders("2026-12")[0];
  if (!edited) throw new Error("missing edited reminder");
  expect(edited).toMatchObject({ time: "16:20", revision: 2 });
  expect(await controller.cancelReminder(edited)).toMatchObject({ ok: true });
  expect(controller.localReminders("2026-12")).toEqual([]);
  expect(synced).toBe(3);
});

it("asks for missing reminder date locally and leaves no finance card", async () => {
  const {controller} = openEnv(offline);
  boot(controller);
  outgoing = 0;
  const reply = await controller.sendMessage("提醒我订阅Grok");
  expect(reply).toMatchObject({ cards: [] });
  expect(outgoing).toBe(0);
  expect(controller.pendingCount()).toBe(0);
});

it("deduplicates concurrent reminders and rejects ambiguous times without transactions", async () => {
  const { controller } = openEnv(offline);
  boot(controller);
  const message = "提醒我明天早上9 点查看Grok订阅的100美金是否到账";
  const [first, second] = await Promise.all([controller.sendMessage(message), controller.sendMessage(message)]);
  expect(first).toMatchObject({ cards: [] });
  expect(second).toMatchObject({ cards: [] });
  expect(controller.localReminders("2026-12")).toHaveLength(1);
  expect(controller.localReminders("2026-12")[0]).toMatchObject({ time: "09:00", title: "查看Grok订阅的100美金是否到账" });
  await controller.sendMessage("提醒我明天早上9点还是10点查账");
  await controller.sendMessage("明天不要提醒我查账");
  await controller.sendMessage("明天早上9点不要提醒我查账");
  await controller.sendMessage("提醒我明天9点或10点查账");
  expect(controller.localReminders("2026-12")).toHaveLength(1);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("stores explicit personal reminder types without transactions and keeps company reminders ordinary", async () => {
  const { controller } = openEnv(offline);
  const { personalId, companyId } = boot(controller);
  const fields = { title: "合成借款事项", date: "2026-12-27", time: "15:20", workspaceId: personalId };
  await expect(controller.saveReminder({ ...fields, category: "loan" })).resolves.toMatchObject({ ok: true });
  const reminder = controller.localReminders("2026-12")[0]!;
  expect(reminder).toMatchObject({ category: "loan", revision: 1 });
  expect(controller.openReminder({ space: "main", workspaceId: personalId, id: reminder.id })).toEqual(reminder);
  await expect(controller.saveReminder({ ...reminder, category: "repayment" })).resolves.toMatchObject({ ok: true });
  expect(controller.localReminders("2026-12")[0]).toMatchObject({ category: "repayment", revision: 2 });
  await expect(controller.saveReminder({ ...fields, category: "other" as never })).resolves.toMatchObject({ ok: false });
  await expect(controller.cancelReminder(reminder)).resolves.toMatchObject({ ok: false });
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
  switchTo(controller, companyId);
  await expect(controller.saveReminder({ ...fields, workspaceId: companyId, category: "loan" })).resolves.toMatchObject({ ok: false });
  await expect(controller.saveReminder({ ...fields, workspaceId: companyId })).resolves.toMatchObject({ ok: true });
  expect(controller.localReminders("2026-12")[0]).toMatchObject({ category: "reminder" });
  switchTo(controller, personalId);
  await expect(controller.cancelReminder(controller.localReminders("2026-12")[0]!)).resolves.toMatchObject({ ok: true });
  expect(controller.localReminders("2026-12")).toEqual([]);
});
