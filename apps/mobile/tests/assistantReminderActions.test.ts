import { domainError, err } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv } from "./phase14ScanFixture";
import { join } from "node:path";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

it.each([
  ["核对款项", "后天别再提醒我核对款项，原来的留着", "2026-12-28", "后天"],
  ["还款", "把明天的信用卡还款也排在后天", "2026-12-27", "明天"],
])("does not substitute a calendar listing when a proposal refers to an existing named reminder: %s", async (title, text, date, source) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({ name: "reminder.list", arguments: { date, source, scope: "day", querySource: source } }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage(`提醒我明天9点${title}`);
  const before = controller.localReminders("2026-12");
  const reply = await controller.sendMessage(text);
  expect(reply).toMatchObject({ cards: [] });
  expect(controller.localReminders("2026-12")).toEqual(before);
});

it("lists only the exact named reminder when asked for its time", async () => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool(request) {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({ name: "reminder.list", arguments: {
        date: "2026-12-27", source: "明天", scope: "item", querySource: request.text, targetTitle: "核对款项",
      } }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天10点开会");
  await controller.sendMessage("提醒我明天9点核对款项");
  await expect(controller.sendMessage("明天核对款项几点提醒我？")).resolves.toMatchObject({
    cards: [{ toolResult: "2026-12-27\n09:00 · 核对款项" }],
  });
});

it.each(["native", "json"] as const)("runs the five-turn reminder journey from a compact local date through %s", async transport => {
  const turns = [
    { text: "明早九点叫我查到账", name: "reminder.create", fields: { date: "2026-12-27", time: "09:00", title: "查到账",
      source: "明早九点", claim: "明早九点叫我查到账", commitment: "explicit" } },
    { text: "改到下午三点", name: "reminder.reschedule", fields: { time: "15:00", source: "下午三点", targetSource: "改到", targetKind: "reference", reference: "R1" } },
    { text: "后天也提醒", name: "reminder.copy", fields: { date: "2026-12-28", source: "后天", targetSource: "也提醒", targetKind: "reference", reference: "R1" } },
    { text: "取消明天的", name: "reminder.cancel", fields: { source: "取消明天的", targetSource: "明天的", targetKind: "reference", reference: "R1" } },
    { text: "撤销", name: "reminder.undo", fields: { source: "撤销", reference: "R1" } },
  ];
  const schedules: (string | undefined)[] = [];
  const states: (string | undefined)[] = [];
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool(request) {
      states.push(request.recentReminderState);
      const { name, fields } = turns.find(turn => turn.text === request.text)!;
      if (transport === "native") yield { type: "start", transport, name };
      else yield { type: "start", transport };
      const args = transport === "json" && name === "reminder.cancel"
        ? { ...fields, targetSource: "的", targetDate: "2026-12-27" } : fields;
      yield { type: "chunk", index: 0, text: JSON.stringify(transport === "native" ? args : { name, arguments: args }) };
      yield { type: "complete" };
    },
  }, { reminderAlarms: { async reconcile(id) { schedules.push(id); return "exact"; }, async exactSettings() {}, async allowNotifications() {} } });
  boot(controller);
  await controller.sendMessage(turns[0]!.text);
  const [original] = controller.localReminders("2026-12");
  expect(original).toMatchObject({ title: "查到账", date: "2026-12-27", time: "09:00", revision: 1 });
  for (const { text, name } of turns.slice(1)) {
    const before = controller.localReminders("2026-12");
    const reply = await controller.sendMessage(text);
    if (!("cards" in reply)) throw new Error("missing change proposal");
    expect(controller.localReminders("2026-12")).toEqual(before);
    const id = reply.cards[0]!.id;
    if (name !== "reminder.undo") await expect(controller.resolveAssistantReminder(id, "select")).resolves.toBe("pending");
    await expect(controller.resolveAssistantReminder(id, "confirm")).resolves.toBe("confirmed");
  }
  const [restored, copy] = controller.localReminders("2026-12");
  expect(restored).toMatchObject({ ...original, time: "15:00", revision: 3 });
  expect(copy).toMatchObject({ title: "查到账", date: "2026-12-28", time: "15:00", revision: 1 });
  expect(schedules).toEqual([original!.id, original!.id, copy!.id, undefined, original!.id]);
  expect(states).toEqual([undefined, "active", "active", "active", "cancelled"]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("does not offer a day-only cancellation when more than one reminder matches", async () => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0,
        text: '{"name":"reminder.cancel","arguments":{"reference":"R1","source":"取消明天的","targetKind":"reference","targetSource":"的","targetDate":"2026-12-27"}}' };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  await controller.sendMessage("提醒我明天10点开会");
  const before = controller.localReminders("2026-12");
  await expect(controller.sendMessage("取消明天的")).resolves.toMatchObject({ cards: [] });
  expect(controller.localReminders("2026-12")).toEqual(before);
});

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
      async *proposeAssistantTool(request) {
        const name = "reminder.list";
        const args = { date, source, offsetDays, scope: "day", querySource: request.text };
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
