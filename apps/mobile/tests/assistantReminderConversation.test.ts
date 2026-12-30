import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";

it("reschedules the same personal reminder from a follow-up and fences its reference on switch", async () => {
  const reconciled: (string | undefined)[] = [];
  const proposals: (string | undefined)[] = [];
  const gateway: AiGatewayPort = {
    async streamChat() { return err(domainError("gateway_failed", "fixture must use the semantic path")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool(request) {
      proposals.push(request.recentReminderReference);
      yield { type: "start", transport: "json" };
      const proposal = request.text === "撤销" || request.text === "我后悔了，把刚才取消的那条恢复一下"
        ? { name: "reminder.undo", arguments: { reference: "R1", source: request.text } }
        : request.text === "后天也提醒"
          ? { name: "reminder.copy", arguments: { reference: "R1", source: "后天", date: "2026-12-28" } }
        : request.text === "刚才那条不用再提醒了，取消吧"
          ? { name: "reminder.cancel", arguments: { reference: "R1", source: request.text } }
          : { name: "reminder.reschedule", arguments: { reference: "R1", time: "15:00", source: "下午三点" } };
      yield { type: "chunk", index: 0, text: JSON.stringify(proposal) };
      yield { type: "complete" };
    },
  };
  const { controller } = openEnv(gateway, { reminderAlarms: {
    async reconcile(id) { reconciled.push(id); return "exact"; },
    async exactSettings() {},
    async allowNotifications() {},
  } });
  const { personalId, companyId } = boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const old = controller.localReminders("2026-12")[0]!;
  await controller.sendMessage("改到下午三点");
  expect(controller.localReminders("2026-12")).toEqual([{ ...old, time: "15:00", revision: 2 }]);
  expect(proposals).toEqual(["R1"]);
  expect(reconciled).toEqual([old.id, old.id]);
  await controller.sendMessage("后天也提醒");
  const copy = controller.localReminders("2026-12").find(row => row.date === "2026-12-28")!;
  expect(copy).toMatchObject({ time: "15:00", title: old.title });
  await controller.sendMessage("刚才那条不用再提醒了，取消吧");
  expect(controller.localReminders("2026-12")).toEqual([copy]);
  await controller.sendMessage("我后悔了，把刚才取消的那条恢复一下");
  expect(controller.localReminders("2026-12")).toEqual([{ ...old, time: "15:00", revision: 3 }, copy]);
  await controller.sendMessage("撤销");
  expect(reconciled).toEqual([old.id, old.id, copy.id, undefined, old.id]);
  switchTo(controller, companyId);
  switchTo(controller, personalId);
  await controller.sendMessage("改到下午三点");
  expect(proposals).toEqual(["R1", "R1", "R1", "R1", "R1", undefined]);
  expect(controller.localReminders("2026-12")).toEqual([{ ...old, time: "15:00", revision: 3 }, copy]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it.each([
  ["刚才那条挪到傍晚六点半吧", "傍晚六点半", "18:30"],
  ["九点太早啦，换成上午十点", "上午十点", "10:00"],
  ["改到15:20吧", "15:20", "15:20"],
])("validates the clock evidence without matching an action phrase: %s", async (text, source, time) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name: "reminder.reschedule", arguments: { reference: "R1", time, source },
      }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const first = controller.localReminders("2026-12")[0]!;
  await controller.sendMessage(text);
  expect(controller.localReminders("2026-12")).toEqual([{ ...first, time, revision: 2 }]);
});

it.each(["new", "switch", "privacy", "manual"] as const)("fences a delayed reminder proposal after %s changes", async change => {
  let release!: () => void;
  let arrived!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { arrived = resolve; });
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      arrived();
      await held;
      yield { type: "start", transport: "native", name: "reminder.reschedule" };
      yield { type: "chunk", index: 0, text: '{"reference":"R1","time":"15:00","source":"下午三点"}' };
      yield { type: "complete" };
    },
  });
  const { personalId, companyId } = boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const original = controller.localReminders("2026-12")[0]!;
  const pending = controller.sendMessage("改到下午三点");
  await started;
  if (change === "new") await controller.sendMessage("提醒我明天10点开会");
  if (change === "switch") {
    switchTo(controller, companyId);
    switchTo(controller, personalId);
  }
  if (change === "privacy") controller.setPrivacyHidden(true);
  if (change === "manual") await controller.saveReminder({ ...original, time: "11:00" });
  release();
  await pending;
  const expected = change === "manual" ? "11:00" : "09:00";
  expect(controller.localReminders("2026-12").find(row => row.id === original.id)?.time).toBe(expected);
  expect(controller.localReminders("2026-12").some(row => row.time === "15:00")).toBe(false);
});
