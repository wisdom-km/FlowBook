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
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name: "reminder.reschedule", arguments: { reference: "R1", time: "15:00", source: "下午三点" },
      }) };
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
  switchTo(controller, companyId);
  switchTo(controller, personalId);
  await controller.sendMessage("改到下午三点");
  expect(proposals).toEqual(["R1", undefined]);
  expect(controller.localReminders("2026-12")).toEqual([{ ...old, time: "15:00", revision: 2 }]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});
