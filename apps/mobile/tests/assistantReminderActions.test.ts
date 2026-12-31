import { domainError, err } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv } from "./phase14ScanFixture";
import { join } from "node:path";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

it("snoozes only the selected reminder that already fired, retaining its calendar time", async () => {
  let schedules = 0;
  const { dir, controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool(request) {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name: "reminder.snooze", arguments: { reference: "R1", targetKind: "reference", targetSource: "刚响的那条", source: request.text },
      }) };
      yield { type: "complete" };
    },
  }, { reminderAlarms: { async reconcile() { schedules++; return "exact"; }, async exactSettings() {}, async allowNotifications() {} } });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const [original] = controller.localReminders("2026-12");
  const db = openNodeSqlExecutor(join(dir, "ledger.db"));
  try {
    await expect(controller.sendMessage("刚响的那条等一会再叫我")).resolves.toMatchObject({ cards: [] });
    db.runSync("UPDATE local_reminders SET state='attempted' WHERE id=?", original!.id);
    const reply = await controller.sendMessage("刚响的那条等一会再叫我");
    if (!("cards" in reply)) throw new Error("missing snooze proposal");
    const id = reply.cards[0]!.id;
    await expect(controller.resolveAssistantReminder(id, "confirm")).resolves.toBe("pending");
    await expect(controller.resolveAssistantReminder(id, "select")).resolves.toBe("pending");
    await expect(controller.resolveAssistantReminder(id, "confirm")).resolves.toBe("confirmed");
    await expect(controller.resolveAssistantReminder(id, "confirm")).resolves.toBe("confirmed");
    expect(controller.localReminders("2026-12")).toMatchObject([{ ...original, revision: 2, state: "planned" }]);
    expect(db.getFirstSync("SELECT notify_at FROM local_reminders WHERE id=?", original!.id))
      .toEqual({ notify_at: Date.parse("2026-12-26T08:05:00Z") });
    expect(schedules).toBe(2);
  } finally { db.closeSync(); }
});

it.each([
  ["native", "2026-12-27", "08:00", "给核对款项定个闹钟，就明天早上八点吧", "direct"],
  ["json", "2026-12-27", "08:00", "给核对款项定个闹钟，就明天早上八点吧", "direct"],
  ["json", "2026-12-28", "08:00", "给核对款项定个闹钟，就明天早上八点吧", "reject"],
  ["native", "2026-12-27", "10:00", "给核对款项定个闹钟，就明天早上八点吧", "reject"],
  ["json", "2026-12-27", "08:00", "她说“给核对款项定个闹钟，就明天早上八点吧”", "preview"],
  ["json", "2026-12-27", "08:00", "先按明天早上八点核对款项，不过别定闹钟", "clarify"],
  ["native", "2026-12-28", "09:00", "信用卡还款后天也提醒", "active-context"],
  ["json", "2026-12-27", "08:00", "给核对款项定个闹钟，就明天早上八点吧", "distinct"],
  ["native", "2026-12-28", "08:00", "后天早上八点叫我开会，另起一条。", "action-apart"],
] as const)("checks semantic reminder creation with %s date %s time %s: %s", async (transport, date, time, text, outcome) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      const name = "reminder.create";
      const args = { date, ...(outcome === "active-context" ? {} : { time }),
        title: outcome === "active-context" ? "信用卡还款" : outcome === "action-apart" ? "开会" : "核对款项",
        source: outcome === "active-context" ? "后天" : outcome === "action-apart" ? "后天早上八点" : "明天早上八点", claim: text,
        independentSource: outcome === "active-context" ? text : outcome === "distinct" ? "给核对款项定个闹钟" :
          outcome === "action-apart" ? "另起一条" : undefined,
        commitment: outcome === "clarify" ? "uncertain" : "explicit" };
      if (transport === "native") yield { type: "start", transport, name };
      else yield { type: "start", transport };
      yield { type: "chunk", index: 0, text: JSON.stringify(transport === "native" ? args : { name, arguments: args }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  if (outcome === "active-context" || outcome === "distinct" || outcome === "action-apart") await controller.sendMessage("提醒我明天9点还款");
  const before = controller.localReminders("2026-12");
  const reply = await controller.sendMessage(text);
  if (!("cards" in reply)) throw new Error("missing reply");
  if (outcome !== "direct" && outcome !== "distinct" && outcome !== "action-apart") expect(controller.localReminders("2026-12")).toEqual(before);
  if (outcome === "active-context") {
    expect(reply.cards[0]).toMatchObject({ simulation: "pending" });
    return;
  }
  if (outcome === "reject" || outcome === "clarify") {
    expect(reply.cards).toEqual([]);
    return;
  }
  if (outcome === "preview") {
    expect(reply.cards[0]).toMatchObject({ simulation: "pending", toolResult: expect.stringContaining("2026-12-27 08:00 · 核对款项") });
    await expect(controller.resolveAssistantReminder(reply.cards[0]!.id, "cancel")).resolves.toBe("cancelled");
    expect(controller.localReminders("2026-12")).toEqual([]);
    return;
  }
  expect(reply.cards).toEqual([]);
  expect(controller.localReminders("2026-12")).toMatchObject(outcome === "action-apart" ? [...before, { date, time, title: "开会" }] :
    [{ date, time, title: "核对款项" }, ...before]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it.each([
  ["native", "2026-12-27", "明天", undefined, true],
  ["json", "2026-12-27", "明天", undefined, true],
  ["json", "2026-12-28", "明天", undefined, false],
  ["native", "2026-12-27", "明儿", 1, true],
  ["json", "2026-12-27", "明儿", 1, true],
  ["json", "2026-12-28", "明儿", 1, false],
  ["json", "2026-12-28", "明天", 2, false],
] as const)(
  "lists only reminders for the independently verified date in %s: %s",
  async (transport, date, source, offsetDays, valid) => {
    const { controller } = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async *proposeAssistantTool() {
        const name = "reminder.list";
        const args = { date, source, offsetDays };
        if (transport === "native") yield { type: "start", transport, name };
        else yield { type: "start", transport };
        yield { type: "chunk", index: 0, text: JSON.stringify(transport === "native" ? args : { name, arguments: args }) };
        yield { type: "complete" };
      },
    });
    boot(controller);
    await controller.sendMessage("提醒我明天9点核对款项");
    await controller.sendMessage("提醒我后天10点开会");
    const before = controller.localReminders("2026-12");
    const reply = await controller.sendMessage(`我想看看${source}都得忙些什么`);
    if (valid) {
      expect(reply).toMatchObject({ cards: [{ toolResult: "2026-12-27\n09:00 · 核对款项" }] });
      if (source === "明儿") expect(reply).toMatchObject({ text: "按 2026-12-27 查询了本机日历。" });
      controller.setPrivacyHidden(true);
      expect(controller.messages().at(-1)?.cards[0]?.toolResult).toBeUndefined();
    } else expect(reply).toMatchObject({ cards: [], text: "请明确要查看提醒的日期。" });
    expect(controller.localReminders("2026-12")).toEqual(before);
    expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
  },
);
