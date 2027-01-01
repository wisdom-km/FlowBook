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
  expect(native).toContain("finance_read");
  expect(json).toContain("finance.read");
  expect(json).toContain("ledger.post");
  expect(json).toContain('{"action":"clarify","reason":"amount"}');
  expect(json).toContain("amount/account/intent/posting_change");
  expect(native).toContain("ledger_post");
  const reminderContract = json!.split("\n").slice(0, -2).join("\n");
  expect(Buffer.byteLength(reminderContract)).toBeLessThan(2150);
  expect(Buffer.byteLength(json!)).toBeLessThan(3400);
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
    text: "助手请求超时，这次没有执行操作。", cards: [], financialReminder: { title: "手动设置财务提醒" },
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
        mode === "native" ? ["reminder_create", "reminder_list", "account_lookup", "ledger_simulate", "finance_read", "ledger_change", "ledger_post"] : undefined);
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
