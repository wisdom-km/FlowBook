import { expect, it } from "vitest";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv } from "./phase14ScanFixture";

const logger = { info() {}, warn() {}, error() {} };
const endpoint = { model: "synthetic", baseUrl: "https://provider.invalid/v1", apiKey: "fixture-key" };

it.each([
  ['{"action":"reminder.copy","source":"后天","targetTitle":"核对款项"}', "copy", false],
  ['{"action":"reminder.copy","source":"后天"}', "copy", true],
  ['{"action":"reminder.copy","source":"后天","targetTitle":"信用卡还款"}', undefined, false],
  ['{"action":"reminder.reschedule","source":"下午三点","targetTitle":"核对款项"}', "reschedule", false],
  ['{"action":"reminder.reschedule","source":"下午三点"}', "reschedule", true],
  ['{"action":"reminder.reschedule","source":"下午三点","targetTitle":"开会"}', undefined, false],
  ['{"action":"reminder.cancel","source":"取消明天的"}', "cancel", true],
  ['{"action":"reminder.cancel","source":"取消后天的"}', undefined, false],
  ['{"action":"reminder.copy","source":"后天","source":"明天"}', undefined, false],
  ['{"action":"reminder.copy","source":"后天","reference":"R1"}', undefined, false],
] as const)("strictly decodes JSON reply %s through the controller", async (content, action, selection) => {
  let requests = 0;
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    fetchFn: async () => {
      requests++;
      return Response.json({ choices: [{ finish_reason: "stop", message: { content } }] });
    } });
  const { controller } = openEnv(gateway);
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const before = controller.localReminders("2026-12");
  const rememberedCancel = content.includes('"reminder.cancel"');
  const reply = await controller.sendMessage(rememberedCancel ? (content.includes("后天") ? "取消后天的" : "取消明天的") :
    content.includes("三点") ? (content.includes("开会") ? "开会那项改到下午三点" : "核对款项改到下午三点") :
    content.includes("信用卡") ? "信用卡还款后天也提醒" : content.includes("targetTitle") ? "核对款项后天也提醒" : "后天也提醒");
  expect(requests).toBe(1);
  const card = "cards" in reply ? reply.cards[0] : undefined;
  expect(card?.reminderAction).toBe(action);
  expect(!!card?.reminderCandidate).toBe(selection);
  if (selection && card) {
    await expect(controller.resolveAssistantReminder(card.id, "confirm")).resolves.toBe("pending");
    await expect(controller.resolveAssistantReminder(card.id, "select")).resolves.toBe("pending");
  }
  expect(controller.localReminders("2026-12")).toEqual(before);
});

it.each([
  '{"action":"ledger.simulate","source":"12元","amountMinor":1200,"amountMinor":1}',
  '{"action":"ledger.simulate","source":"12元","amountMinor":12e2}',
  '{"action":"ledger.simulate","source":"12元","amountMinor":1200.00000000000001}',
  '{"action":"ledger.simulate","source":"12元","amountMinor":1200,"unknown":1}',
  '{"action":"ledger.simulate","source":"12元","amountMinor":1200,"\\u0061mountMinor":2}',
])("rejects malformed flat money proposals without repairing them", async content => {
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    fetchFn: async () => Response.json({ choices: [{ finish_reason: "stop", message: { content } }] }) });
  const { controller } = openEnv(gateway);
  boot(controller);
  expect(await controller.sendMessage("演练记录12元")).toMatchObject({ cards: [] });
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("rejects ambiguous target selection and expires an edit after selection when the revision changes", async () => {
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    fetchFn: async () => Response.json({ choices: [{ finish_reason: "stop", message: {
      content: '{"action":"reminder.reschedule","source":"下午三点"}',
    } }] }) });
  const { controller } = openEnv(gateway);
  const { personalId } = boot(controller);
  await controller.saveReminder({ workspaceId: personalId, title: "交水费", date: "2026-12-27", time: "10:00" });
  await controller.sendMessage("提醒我明天9点核对款项");
  const before = controller.localReminders("2026-12");
  await expect(controller.sendMessage("核对款项和交水费都改到下午三点")).resolves.toMatchObject({ cards: [] });
  await expect(controller.sendMessage("那条改到下午三点或下午四点")).resolves.toMatchObject({ cards: [] });
  const reply = await controller.sendMessage("那条改到下午三点");
  const card = "cards" in reply ? reply.cards[0] : undefined;
  expect(card?.reminderCandidate).toBeDefined();
  if (!card) throw new Error("missing reminder target");
  await controller.resolveAssistantReminder(card.id, "select");
  const original = before.find(row => row.title === "核对款项");
  if (!original) throw new Error("missing original reminder");
  await controller.saveReminder({ ...original, time: "11:00" });
  expect(await controller.resolveAssistantReminder(card.id, "confirm")).toBe("expired");
  expect(controller.localReminders("2026-12").find(row => row.id === original.id)).toMatchObject({ time: "11:00", revision: 2 });
});

it.each([
  ["reminder.cancel", "取消明天的", "取消明天的", "明天", undefined, true],
  ["reminder.cancel", "取消明天的，后天的保留", "取消明天的", "后天", undefined, false],
  ["reminder.copy", "明天那条后天也提醒", "后天", "明天", undefined, true],
  ["reminder.copy", "明天那条后天也提醒", "后天", "后天", undefined, false],
  ["reminder.reschedule", "明天9点那条改到下午三点", "下午三点", "明天", "9点", true],
  ["reminder.reschedule", "明天9点那条改到下午三点", "下午三点", "明天", "下午三点", false],
  ["reminder.copy", "9点那条后天同一时间提醒", "后天", undefined, "9点", true],
  ["reminder.copy", "那条后天同一时间提醒", "后天", undefined, "同一时间", false],
] as const)("validates original date and clock evidence before offering an unnamed %s candidate", async (
  action, text, source, targetDateSource, targetTimeSource, visible,
) => {
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    fetchFn: async () => Response.json({ choices: [{ finish_reason: "stop", message: {
      content: JSON.stringify({ action, source, targetDateSource, targetTimeSource }),
    } }] }) });
  const { controller } = openEnv(gateway);
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const before = controller.localReminders("2026-12");
  const reply = await controller.sendMessage(text);
  const card = "cards" in reply ? reply.cards[0] : undefined;
  expect(!!card?.reminderCandidate).toBe(visible);
  if (card) {
    await expect(controller.resolveAssistantReminder(card.id, "confirm")).resolves.toBe("pending");
    await expect(controller.resolveAssistantReminder(card.id, "select")).resolves.toBe("pending");
  }
  expect(controller.localReminders("2026-12")).toEqual(before);
});

it("uses the flat JSON contract across the reminder journey and preserves local results", async () => {
  const claim = "明早九点叫我查到账";
  const replies = [
    { action: "reminder.create", source: "明早九点", title: "查到账", claim, commitment: "uncertain" },
    { action: "reminder.create", source: "明早九点", title: "查到账", claim },
    { action: "reminder.create", source: "明早九点", title: "查到账", claim, commitment: "explicit" },
    { action: "reminder.reschedule", source: "下午三点" },
    { action: "reminder.copy", source: "后天" },
    { action: "reminder.cancel", source: "取消明天的" },
    { action: "reminder.undo", source: "撤销" },
    { action: "reminder.list_item", source: "后天", targetTitle: "查到账" },
  ];
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    fetchFn: async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(replies.shift()) } }] }) });
  const { controller } = openEnv(gateway);
  boot(controller);
  for (let attempt = 0; attempt < 2; attempt++) {
    await controller.sendMessage(claim);
    expect(controller.localReminders("2026-12")).toEqual([]);
  }
  await controller.sendMessage(claim);
  const [original] = controller.localReminders("2026-12");
  expect(original).toMatchObject({ date: "2026-12-27", time: "09:00" });
  const change = async (message: string, action: string) => {
    const reply = await controller.sendMessage(message);
    const card = "cards" in reply ? reply.cards[0] : undefined;
    expect(card?.reminderAction).toBe(action);
    if (!card) throw new Error("missing reminder card");
    if (card.reminderCandidate) await controller.resolveAssistantReminder(card.id, "select");
    expect(await controller.resolveAssistantReminder(card.id, "confirm")).toBe("confirmed");
  };
  await change("那条挪到下午三点", "reschedule");
  await change("后天也提醒", "copy");
  await change("取消明天的", "cancel");
  await change("撤销", "undo");
  expect(controller.localReminders("2026-12")).toEqual([
    expect.objectContaining({ id: original?.id, date: "2026-12-27", time: "15:00", revision: 3 }),
    expect.objectContaining({ date: "2026-12-28", time: "15:00", revision: 1 }),
  ]);
  const query = await controller.sendMessage("后天查到账几点提醒");
  expect(query).toMatchObject({ cards: [{ toolKind: "reminder", simulation: "confirmed" }] });
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
  expect(replies).toHaveLength(0);
});

it("verifies separate verbatim date and time evidence without defaulting a conflicting clock",async()=>{
  const claim = "后天帮我盯一下云盘续费，上午十一点叫我";
  const replies = ["下午两点","上午十一点"];
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode:"json" }, vision:endpoint,
    fetchFn: async()=>Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({
      action:"reminder.create",source:"后天",timeSource:replies.shift(),title:"云盘续费",claim,commitment:"explicit",
    })}}]}) });
  const {controller}=openEnv(gateway);
  boot(controller);
  await controller.sendMessage(claim);
  expect(controller.localReminders("2026-12")).toHaveLength(0);
  await controller.sendMessage(claim);
  expect(controller.localReminders("2026-12")).toMatchObject([{date:"2026-12-28",time:"11:00",title:"云盘续费"}]);
});
