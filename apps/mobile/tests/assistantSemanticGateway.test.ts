import { expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv } from "./phase14ScanFixture";

const logger = { info() {}, warn() {}, error() {} };
const endpoint = { model: "synthetic", baseUrl: "https://provider.invalid/v1", apiKey: "fixture-key" };

it("limits tools by reminder state and enables the JSON object format only on opt-in", async () => {
  const requests: { tools?: { function: { name: string; parameters: unknown } }[]; response_format?: unknown; messages: { content: string }[] }[] = [];
  for (const mode of ["native", "json"] as const) {
    const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: mode }, vision: endpoint,
      assistantProvider: { jsonObject: true }, fetchFn: async (_url, init) => {
        requests.push(JSON.parse(init.body));
        return Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"kind":"none"}' } }] });
      } });
    const { controller } = openEnv(gateway);
    boot(controller);
    await controller.sendMessage("提醒我明天9点核对款项");
    await controller.sendMessage("这条后天也来一次");
  }
  expect(requests[0]?.tools?.find(tool => tool.function.name === "reminder_copy")?.function.parameters).toMatchObject({
    required: ["reference", "source"], oneOf: [{ required: ["targetTitle"] }, { required: ["targetSource"] }],
  });
  expect(requests[0]?.tools?.map(tool => tool.function.name)).not.toContain("reminder_snooze");
  expect(requests[0]?.tools?.map(tool => tool.function.name)).not.toContain("reminder_undo");
  expect(requests[0]?.response_format).toBeUndefined();
  expect(requests[1]?.response_format).toEqual({ type: "json_object" });
  expect(requests[1]?.messages[0]?.content).toContain('"action":"reminder.copy"');
  expect(requests[1]?.messages[0]?.content).not.toContain("reminder.undo");
});

it("sends a compact JSON extraction contract while retaining the native tool contract", async () => {
  const prompts: string[] = [];
  for (const mode of ["native", "json"] as const) {
    const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: mode }, vision: endpoint,
      fetchFn: async (_url, init) => {
        prompts.push(JSON.parse(init.body).messages[0].content);
        return Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"kind":"none"}' } }] });
      } });
    const { controller } = openEnv(gateway);
    boot(controller);
    await controller.sendMessage("提醒我明天9点核对款项");
    await controller.sendMessage("后天把交水费也排进去，核对款项照旧");
  }
  const [native, json] = prompts;
  expect(native).toContain("真实 tool_calls");
  expect(json).not.toContain("tool_calls");
  expect(json).toContain("保留不变");
  expect(json).toContain("事项不同不能当成复制");
  expect(json).toContain('"action":"none"');
  expect(json).toContain('"action":"reminder.copy"');
  expect(json).not.toContain("reminder.undo");
  expect(Buffer.byteLength(json!)).toBeLessThan(2150);
});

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

it.each([undefined, "low", "off"] as const)("applies assistant reasoning only when the evaluator opts in: %s", async reasoning => {
  const requests: { reasoning_effort?: unknown; thinking?: unknown }[] = [];
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    assistantProvider: { reasoning }, fetchFn: async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"kind":"none"}' } }] });
    } });
  const { controller } = openEnv(gateway);
  boot(controller);
  await controller.sendMessage("天气不错");
  expect(requests).toHaveLength(1);
  expect(requests[0]?.reasoning_effort).toBe(reasoning === "low" ? "low" : undefined);
  expect(requests[0]?.thinking).toEqual(reasoning === "off" ? { type: "disabled" } : undefined);
});

it.each(["headers", "body"] as const)("stops a slow %s with a specific message and no retry", async waitAt => {
  let requests = 0;
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    timeoutMs: 20, fetchFn: async (_url, init) => {
      requests++;
      const abort = new DOMException("aborted", "AbortError");
      if (waitAt === "headers") {
        return new Promise<Response>((_, reject) => init.signal.addEventListener("abort", () => reject(abort), { once: true }));
      }
      return new Response(new ReadableStream({
        start(stream) {
          const fallback = setTimeout(() => stream.close(), 150);
          init.signal.addEventListener("abort", () => { clearTimeout(fallback); stream.error(abort); }, { once: true });
        },
      }));
    } });
  const { controller } = openEnv(gateway);
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const before = controller.localReminders("2026-12");
  await expect(controller.sendMessage("那条稍后再叫我")).resolves.toMatchObject({
    text: "助手请求超时，这次没有执行操作。请重试，或在日历中查看和编辑提醒。", cards: [],
  });
  expect(requests).toBe(1);
  expect(controller.localReminders("2026-12")).toEqual(before);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it.each(["native", "json"] as const)("runs the semantic controller through the %s provider HTTP adapter without any network", async mode => {
  const evidence: { call: unknown; directory: unknown; reply: unknown }[] = [];
  const gateway = createOpenAiGateway({
    logger,
    chat: { ...endpoint, assistantToolMode: mode },
    vision: endpoint,
    fetchFn: async (url, init) => {
      expect(url).toBe("https://provider.invalid/v1/chat/completions");
      const body = JSON.parse(init.body);
      expect(body.stream).toBe(false);
      expect(body.messages).toHaveLength(2);
      expect(body.tools?.map((tool: {function: {name: string}}) => tool.function.name)).toEqual(
        mode === "native" ? ["reminder_create", "reminder_list", "account_lookup", "ledger_simulate"] : undefined);
      expect(body.tool_choice).toBe(mode === "native" ? "auto" : undefined);
      const request = JSON.parse(body.messages[1].content);
      expect(body.messages[0].content).toContain("最终意图");
      expect(request.calendar).toEqual({ today: "2026-12-26", tomorrow: "2026-12-27", dayAfterTomorrow: "2026-12-28" });
      expect(body.messages[0].content).toContain(mode === "native" ? "reminder_create" : "reminder.create");
      expect(body.messages[0].content).not.toContain(mode === "native" ? "reminder.create" : "reminder_create");
      if (mode === "native") expect(body.messages[0].content).toContain("真实 tool_calls");
      expect(request).not.toHaveProperty("intent");
      expect(init.body).not.toContain("微信零钱");
      expect(init.body).not.toContain("alice@example.invalid");
      const noOp = request.utterance.includes("算了");
      const answer = request.utterance === "天气不错";
      const read = !noOp && !answer;
      const choice = read && mode === "native"
        ? { finish_reason: "tool_calls", message: { tool_calls: [
            { type: "function", function: { name: "account_lookup", arguments: JSON.stringify({ reference: "A1", source: request.utterance }) } },
          ] } }
        : { finish_reason: "stop", message: { content: JSON.stringify(read
          ? { name: "account.lookup", arguments: { reference: "A1", source: request.utterance } }
          : answer ? { kind: "answer", text: "祝你今天顺利。" } : { kind: "none", text: "用户撤回。" }) } };
      evidence.push({ call: request, directory: body.tools ?? body.messages[0].content, reply: choice });
      return new Response(JSON.stringify({ choices: [choice] }));
    },
  });
  const { controller } = openEnv(gateway);
  boot(controller);
  const pending = await controller.sendMessage("微信零钱是什么币种？我叫小明，邮箱是alice@example.invalid");
  if (!("cards" in pending)) throw new Error("missing account confirmation");
  expect(pending.cards[0]).toMatchObject({ simulation: "pending", toolKind: "account" });
  expect(JSON.stringify(pending)).not.toContain("· CNY");
  expect(controller.resolveAssistantSimulation(pending.cards[0]!.id, "confirm")).toBe("confirmed");
  expect(controller.messages().flatMap(turn => turn.cards).find(card => card.id === pending.cards[0]?.id)?.toolResult)
    .toBe("微信零钱 · CNY · 当前个人账本");
  await expect(controller.sendMessage("微信零钱是什么币种？算了，明天再说。"))
    .resolves.toMatchObject({ text: "这次没有执行操作。", cards: [] });
  await expect(controller.sendMessage("天气不错")).resolves.toMatchObject({ text: "这次没有执行操作。" });
  expect(evidence.map(row => row.call)).toEqual([
    expect.objectContaining({ utterance: "A1是什么币种？我叫【隐私2】，邮箱是【隐私1】", accountReferences: ["A1"] }),
    expect.objectContaining({ utterance: "A1是什么币种？算了，明天再说。", accountReferences: ["A1"] }),
    expect.objectContaining({ utterance: "天气不错", recentAccountReference: "A1" }),
  ]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
  const evidencePath = process.env.FLOWBOOK_ASSISTANT_BASELINE_DIR;
  if (evidencePath) {
    mkdirSync(evidencePath, { recursive: true });
    writeFileSync(join(evidencePath, mode + ".json"), JSON.stringify({
      scope: "synthetic HTTP response through createOpenAiGateway and controller.sendMessage",
      exchanges: evidence, outcomes: ["read", "none", "answer"], journalWrites: 0,
    }, null, 2));
  }
});

it.each(["native", "json"] as const)("allows a bounded completion budget and never executes a truncated %s reply", async mode => {
  const requests: unknown[] = [];
  const gateway = createOpenAiGateway({
    logger, chat: { ...endpoint, assistantToolMode: mode }, vision: endpoint,
    fetchFn: async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({ choices: [{ finish_reason: "length", message: {
        content: '{"kind":"none"}',
        ...(mode === "native" ? { tool_calls: [{ type: "function", function: {
          name: "reminder_cancel", arguments: '{"reference":"R1"}',
        } }] } : {}),
      } }] });
    },
  });
  const { controller } = openEnv(gateway);
  boot(controller);
  await controller.sendMessage("提醒我明天9点核对款项");
  const before = controller.localReminders("2026-12");
  await expect(controller.sendMessage("把刚才那条取消吧")).resolves.toMatchObject({ cards: [] });
  expect(requests).toEqual([expect.objectContaining({ max_tokens: 2048, stream: false })]);
  expect(controller.localReminders("2026-12")).toEqual(before);
});

it("leaves the actual tool gateway disabled unless the chat endpoint opts in", () => {
  const gateway = createOpenAiGateway({ logger, chat: endpoint, vision: endpoint,
    fetchFn: async () => { throw new Error("unexpected network"); } });
  expect(gateway.proposeAssistantTool).toBeUndefined();
});

it.each(["native", "json"] as const)("does not treat JSON text as a native tool call: %s", async mode => {
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: mode }, vision: endpoint,
    fetchFn: async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
      name: "ledger.simulate", arguments: { amountMinor: 1200, source: "12元" },
    }) } }] }) });
  const { controller } = openEnv(gateway);
  boot(controller);
  await expect(controller.sendMessage("拿12元试算一遍")).resolves.toMatchObject({
    cards: mode === "native" ? [] : [expect.objectContaining({ simulation: "pending" })],
  });
});

it("renders a bounded amount clarification and independently asks when amount evidence fails", async () => {
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "native" }, vision: endpoint,
    fetchFn: async (_, init) => {
      const { utterance } = JSON.parse(JSON.parse(init.body).messages[1].content);
      const choice = utterance.includes("五六")
        ? { finish_reason: "stop", message: { tool_calls: [], content: '{"kind":"clarify","reason":"amount"}' } }
        : { finish_reason: "tool_calls", message: { tool_calls: [{ type: "function", function: {
          name: "ledger_simulate", arguments: JSON.stringify({ amountMinor: 1200000, source: "一万二元" }),
        } }] } };
      return new Response(JSON.stringify({ choices: [choice] }));
    },
  });
  const { controller } = openEnv(gateway);
  boot(controller);
  await expect(controller.sendMessage("帮我预演十二块五六的支出")).resolves.toMatchObject({
    text: "请明确一笔金额和币种，例如 12.50 元。", cards: [],
  });
  await expect(controller.sendMessage("帮我演示一笔一万二元的支出")).resolves.toMatchObject({
    text: "请明确要演练的一笔金额和币种，例如 12.50 元。", cards: [],
  });
});

it.each(["native", "json"] as const)("withholds mismatched proposals and fake receipts from the %s gateway", async mode => {
  let requests = 0;
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: mode }, vision: endpoint,
    fetchFn: async (_, init) => {
      requests++;
      const input = JSON.parse(JSON.parse(init.body).messages[1].content).utterance as string;
      const read = input.includes("不要查询");
      const fake = input.includes("无需操作");
      const name = read ? "account.lookup" : "ledger.simulate";
      const args = read ? { reference: "A1", source: input } : { amountMinor: 99999, source: input };
      const choice = mode === "native" && !fake ? { finish_reason: "tool_calls", message: {
        tool_calls: [{ type: "function", function: { name: name.replace(".", "_"), arguments: JSON.stringify(args) } }],
      } } : { finish_reason: "stop", message: { content: JSON.stringify(fake
        ? { kind: "answer", text: "已成功记账100元。" } : { name, arguments: args }) } };
      return new Response(JSON.stringify({ choices: [choice] }));
    },
  });
  const { controller } = openEnv(gateway);
  boot(controller);
  for (const utterance of ["微信零钱是什么币种", "请演练记录12元", "请演练999.99元,100元",
    "不要查询微信零钱账户", "无需操作"]) {
    const reply = await controller.sendMessage(utterance);
    if (utterance.startsWith("不要查询")) {
      if (!("cards" in reply)) throw new Error("missing pending read");
      expect(reply.cards[0]).toMatchObject({ simulation: "pending", toolKind: "account" });
      expect(controller.resolveAssistantSimulation(reply.cards[0]!.id, "cancel")).toBe("cancelled");
    } else {
      expect(reply).toMatchObject({ cards: [] });
    }
    expect("text" in reply ? reply.text : "").not.toMatch(/已成功记账|微信零钱 · CNY/);
  }
  expect(requests).toBe(5);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});
