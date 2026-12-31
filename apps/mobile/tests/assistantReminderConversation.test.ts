import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";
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
] as const)("checks semantic reminder creation with %s date %s time %s: %s", async (transport, date, time, text, outcome) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      const name = "reminder.create";
      const args = { date, time, title: "核对款项", source: "明天早上八点", claim: text,
        commitment: outcome === "clarify" ? "uncertain" : "explicit" };
      if (transport === "native") yield { type: "start", transport, name };
      else yield { type: "start", transport };
      yield { type: "chunk", index: 0, text: JSON.stringify(transport === "native" ? args : { name, arguments: args }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  const reply = await controller.sendMessage(text);
  if (!("cards" in reply)) throw new Error("missing reply");
  if (outcome !== "direct") expect(controller.localReminders("2026-12")).toEqual([]);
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
  expect(controller.localReminders("2026-12")).toMatchObject([{ date, time, title: "核对款项" }]);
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
      yield { type: "chunk", index: 0, text: JSON.stringify({ ...proposal, arguments: proposal.name === "reminder.undo" ? proposal.arguments : { ...proposal.arguments, targetKind: "reference", targetSource: request.text } }) };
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
  const change = await controller.sendMessage("改到下午三点");
  if (!("cards" in change)) throw new Error("missing reschedule preview");
  expect(controller.localReminders("2026-12")).toEqual([old]);
  await expect(controller.resolveAssistantReminder(change.cards[0]!.id, "select")).resolves.toBe("pending");
  expect(controller.localReminders("2026-12")).toEqual([old]);
  await expect(controller.resolveAssistantReminder(change.cards[0]!.id, "confirm")).resolves.toBe("confirmed");
  expect(controller.localReminders("2026-12")).toEqual([{ ...old, time: "15:00", revision: 2 }]);
  expect(proposals).toEqual(["R1"]);
  expect(reconciled).toEqual([old.id, old.id]);
  const duplicate = await controller.sendMessage("后天也提醒");
  if (!("cards" in duplicate)) throw new Error("missing copy preview");
  expect(controller.localReminders("2026-12")).toHaveLength(1);
  await expect(controller.resolveAssistantReminder(duplicate.cards[0]!.id, "select")).resolves.toBe("pending");
  await expect(controller.resolveAssistantReminder(duplicate.cards[0]!.id, "confirm")).resolves.toBe("confirmed");
  const copy = controller.localReminders("2026-12").find(row => row.date === "2026-12-28")!;
  expect(copy).toMatchObject({ time: "15:00", title: old.title });
  const cancellation = await controller.sendMessage("刚才那条不用再提醒了，取消吧");
  if (!("cards" in cancellation)) throw new Error("missing cancellation card");
  expect(cancellation.cards[0]).toMatchObject({ toolKind: "reminder", simulation: "pending" });
  expect(controller.localReminders("2026-12")).toHaveLength(2);
  await expect(controller.resolveAssistantReminder(cancellation.cards[0]!.id, "select")).resolves.toBe("pending");
  await expect(controller.resolveAssistantReminder(cancellation.cards[0]!.id, "confirm")).resolves.toBe("confirmed");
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

it.each(["把明天下午三点开会的提醒取消", "取消明天上午十点的提醒", "别取消刚才的提醒，照常就好"])(
  "does not delete a reminder from a wrong model cancellation proposal: %s", async text => {
    const { controller } = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async *proposeAssistantTool(request) {
        yield { type: "start", transport: "json" };
        yield { type: "chunk", index: 0, text: JSON.stringify({
          name: "reminder.cancel", arguments: { reference: "R1", source: request.text, targetKind: "reference", targetSource: request.text },
        }) };
        yield { type: "complete" };
      },
    });
    boot(controller);
    await controller.sendMessage("提醒我明天9点核对款项");
    const original = controller.localReminders("2026-12");
    const reply = await controller.sendMessage(text);
    if (!("cards" in reply)) throw new Error("missing reply");
    if (!text.startsWith("别")) expect(reply.cards).toEqual([]);
    expect(controller.localReminders("2026-12")).toEqual(original);
    if (reply.cards[0]) await expect(controller.resolveAssistantReminder(reply.cards[0].id, "cancel")).resolves.toBe("cancelled");
    expect(controller.localReminders("2026-12")).toEqual(original);
  });

it.each([
  ["刚才那条挪到傍晚六点半吧", "傍晚六点半", "18:30"],
  ["九点太早啦，换成上午十点", "上午十点", "10:00"],
  ["前面那件事上午十点再叫我，九点的就别响了", "上午十点", "10:00"],
  ["改到15:20吧", "15:20", "15:20"],
])("validates the clock evidence without matching an action phrase: %s", async (text, source, time) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool(request) {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name: "reminder.reschedule", arguments: { reference: "R1", time, source, targetKind: "reference", targetSource: request.text },
      }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const first = controller.localReminders("2026-12")[0]!;
  const preview = await controller.sendMessage(text);
  if (!("cards" in preview)) throw new Error("missing reschedule preview");
  expect(controller.localReminders("2026-12")).toEqual([first]);
  await expect(controller.resolveAssistantReminder(preview.cards[0]!.id, "select")).resolves.toBe("pending");
  await expect(controller.resolveAssistantReminder(preview.cards[0]!.id, "confirm")).resolves.toBe("confirmed");
  expect(controller.localReminders("2026-12")).toEqual([{ ...first, time, revision: 2 }]);
});

it.each([
  ["native", "明天早上九点", "09:00", "2026-12-27", true],
  ["json", "明天早上九点", "09:00", "2026-12-27", true],
  ["native", "明天早上九点", "10:00", "2026-12-27", false],
  ["json", "明天早上九点", "09:00", "2026-12-28", false],
  ["json", "上午十点", "09:00", undefined, false],
] as const)("validates original reference evidence through %s: %s %s %s", async (transport, targetSource, targetTime, targetDate, valid) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      const name = "reminder.reschedule";
      const args = { reference: "R1", time: "10:00", source: "上午十点", targetKind: "reference", targetSource, targetTime, targetDate };
      if (transport === "native") yield { type: "start", transport, name };
      else yield { type: "start", transport };
      yield { type: "chunk", index: 0, text: JSON.stringify(transport === "native" ? args : { name, arguments: args }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const original = controller.localReminders("2026-12")[0]!;
  const reply = await controller.sendMessage("明天早上九点太早啦，换成上午十点");
  if (!("cards" in reply)) throw new Error("missing reply");
  expect(controller.localReminders("2026-12")).toEqual([original]);
  if (!valid) {
    expect(reply).toMatchObject({ cards: [], text: "没有匹配到单一提醒。请核对事项、日期和时间。" });
    return;
  }
  expect(reply.cards[0]).toMatchObject({ toolKind: "reminder", simulation: "pending" });
  await expect(controller.resolveAssistantReminder(reply.cards[0]!.id, "select")).resolves.toBe("pending");
  await expect(controller.resolveAssistantReminder(reply.cards[0]!.id, "confirm")).resolves.toBe("confirmed");
  expect(controller.localReminders("2026-12")).toEqual([{ ...original, time: "10:00", revision: 2 }]);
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
      yield { type: "chunk", index: 0, text: '{"reference":"R1","time":"15:00","source":"下午三点","targetKind":"reference","targetSource":"改到下午三点"}' };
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

it.each([
  ["明早九点的体检不用通知我了，帮我撤掉", "reminder.cancel", "体检", {}, "核对款项"],
  ["把开会那条挪到下午三点", "reminder.reschedule", "开会", { time: "15:00", source: "下午三点" }, "核对款项"],
  ["后天也照样提醒我开会", "reminder.copy", "开会", { date: "2026-12-28", source: "后天" }, "核对款项"],
  ["取消信用卡还款", "reminder.cancel", "信用卡还款", {}, "还款"],
  ["房贷还款挪到下午三点", "reminder.reschedule", "房贷还款", { time: "15:00", source: "下午三点" }, "还款"],
  ["信用卡还款后天也提醒", "reminder.copy", "信用卡还款", { date: "2026-12-28", source: "后天" }, "还款"],
  ["未核对款项挪到下午三点", "reminder.reschedule", "未核对款项", { time: "15:00", source: "下午三点" }, "核对款项"],
])("rejects the wrong explicit reminder subject without substituting the recent one: %s", async (text, name, title, fields, originalTitle) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name, arguments: { reference: "R1", source: title, targetKind: "explicit", targetSource: title, targetTitle: title, ...fields },
      }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage(`提醒我明天9点${originalTitle}`);
  const reminder = controller.localReminders("2026-12")[0]!;
  await expect(controller.sendMessage(text)).resolves.toMatchObject({ text: "没有匹配到单一提醒。请核对事项、日期和时间。", cards: [] });
  expect(controller.localReminders("2026-12")).toEqual([reminder]);
});

it.each([
  ["开会那条挪到下午三点", "reminder.reschedule", "下午三点", { time: "15:00" }],
  ["开会那条后天也提醒", "reminder.copy", "后天", { date: "2026-12-28" }],
  ["取消开会那条", "reminder.cancel", "开会那条", {}],
])("never executes a mislabeled recent-target proposal without confirmation: %s", async (text, name, source, extra) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name, arguments: { reference: "R1", source, targetKind: "reference", targetSource: "开会那条", ...extra },
      }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const original = controller.localReminders("2026-12");
  const reply = await controller.sendMessage(text);
  if (!("cards" in reply)) throw new Error("missing reminder preview");
  expect(reply.text).toBe("你指的是哪条提醒？请选择对应事项，或取消后补充日期和名称。");
  expect(reply.cards[0]).toMatchObject({ toolKind: "reminder", simulation: "pending", reminderCandidate: expect.stringContaining("核对款项") });
  expect(reply.cards[0]?.toolResult).toBeUndefined();
  await expect(controller.resolveAssistantReminder(reply.cards[0]!.id, "confirm")).resolves.toBe("pending");
  expect(controller.localReminders("2026-12")).toEqual(original);
  await expect(controller.resolveAssistantReminder(reply.cards[0]!.id, "cancel")).resolves.toBe("cancelled");
  expect(controller.localReminders("2026-12")).toEqual(original);
});

it.each([
  ["把核对款项改到下午三点", "reminder.reschedule", "下午三点", { time: "15:00" }, [{date:"2026-12-27",time:"15:00"}]],
  ["核对款项后天也提醒", "reminder.copy", "后天", { date: "2026-12-28" }, [{date:"2026-12-27",time:"09:00"},{date:"2026-12-28",time:"09:00"}]],
])("directly executes a uniquely matched explicitly named reminder: %s", async (text, name, source, extra, expected) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name, arguments: { reference: "R1", source, targetKind: "explicit", targetSource: "核对款项", targetTitle: "核对款项", ...extra },
      }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  await expect(controller.sendMessage(text)).resolves.toMatchObject({ cards: [] });
  expect(controller.localReminders("2026-12").map(({date,time}) => ({date,time}))).toEqual(expected);
});

it.each([
  ["后天同一时间再叫我一回，原来的留着", "reference", "同一时间", undefined],
  ["核对款项这事后天也提醒一次", "explicit", "核对款项这事", "核对款项"],
  ["核对款项后天照旧再来一份，明天的别动", "explicit", "核对款项", "核对款项"],
])("validates destination date separately from the reminder target: %s", async (text, targetKind, targetSource, targetTitle) => {
  const { controller } = openEnv({
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async *proposeAssistantTool() {
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({
        name: "reminder.copy", arguments: { reference: "R1", source: text, date: "2026-12-28", targetKind, targetSource, targetTitle },
      }) };
      yield { type: "complete" };
    },
  });
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const reply = await controller.sendMessage(text);
  if (!("cards" in reply)) throw new Error("missing reply");
  if (targetKind === "reference") {
    expect(controller.localReminders("2026-12")).toHaveLength(1);
    expect(reply.cards[0]).toMatchObject({ simulation: "pending", toolKind: "reminder" });
    await expect(controller.resolveAssistantReminder(reply.cards[0]!.id, "select")).resolves.toBe("pending");
    await expect(controller.resolveAssistantReminder(reply.cards[0]!.id, "confirm")).resolves.toBe("confirmed");
  } else expect(reply.cards).toEqual([]);
  expect(controller.localReminders("2026-12")).toMatchObject([
    { title: "核对款项", date: "2026-12-27", time: "09:00" },
    { title: "核对款项", date: "2026-12-28", time: "09:00" },
  ]);
});
