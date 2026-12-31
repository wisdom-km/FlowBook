import { expect, it } from "vitest";
import { createAssistantTiming, readAssistantResponseBody } from "../src/adapters/ai/assistantTiming";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv } from "./phase14ScanFixture";
import { safeReturnedAssistantModel } from "./assistantEvaluationTiming";

it("measures request preparation, headers, a nonempty chunk, body and parsing separately", async () => {
  let now = 10;
  const timing = createAssistantTiming(() => now);
  now = 15;
  timing.mark("prepared");
  now = 34;
  timing.mark("headers");
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (now === 34) {
        now = 40;
        controller.enqueue(new Uint8Array());
      } else if (now === 40) {
        now = 55;
        controller.enqueue(new TextEncoder().encode("{}"));
      } else {
        now = 70;
        controller.close();
      }
    },
  });
  const body = await readAssistantResponseBody(new Response(stream), timing.mark);
  expect(body).toBe("{}");
  now = 73;
  timing.mark("parsed");
  expect(timing.snapshot()).toEqual({
    preparationMs: 5, responseHeadersMs: 19, firstBodyChunkMs: 40,
    bodyReadMs: 36, parseMs: 3, elapsedMs: 63, lastCompletedStage: "parsed",
  });
});

it("preserves the last completed phase on timeout without inventing body or parse latencies", async () => {
  let now = 0;
  const timing = createAssistantTiming(() => now);
  timing.mark("prepared");
  now = 40;
  timing.mark("headers");
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (now === 40) {
        now = 90;
        controller.enqueue(new Uint8Array([123]));
      } else {
        now = 10_000;
        controller.error(new DOMException("synthetic", "AbortError"));
      }
    },
  });
  await expect(readAssistantResponseBody(new Response(stream), timing.mark)).rejects.toMatchObject({ name: "AbortError" });
  expect(timing.snapshot()).toEqual({
    preparationMs: 0, responseHeadersMs: 40, firstBodyChunkMs: 90,
    elapsedMs: 10_000, lastCompletedStage: "first_body_chunk",
  });
});

it("retains completed headers on an empty-body fallback and never fabricates a first chunk", async () => {
  let now = 0;
  const timing = createAssistantTiming(() => now);
  timing.mark("prepared");
  now = 14;
  timing.mark("headers");
  const response = { body: null, async text() { now = 22; return "{}"; } } as Response;
  await expect(readAssistantResponseBody(response, timing.mark)).resolves.toBe("{}");
  expect(timing.snapshot()).toEqual({
    preparationMs: 0, responseHeadersMs: 14, bodyReadMs: 8, elapsedMs: 22, lastCompletedStage: "body_read",
  });
});

it("only records a safe returned model identifier that does not contain the credential", () => {
  const key = "synthetic-credential";
  expect(safeReturnedAssistantModel("deepseek-v4.1-flash-economy", key)).toBe("deepseek-v4.1-flash-economy");
  expect(safeReturnedAssistantModel("doubao-seed-2.1-lite", key)).toBe("doubao-seed-2.1-lite");
  for (const model of [key, "x/" + key, "https://example.com?token=secret", "broken\nmodel", "x".repeat(161), 12]) {
    expect(safeReturnedAssistantModel(model, key)).toBeUndefined();
  }
});

it.each([false, true])("keeps product phase diagnostics optional, correlated and content-free (%s)", async diagnostics => {
  const events: { event: string; requestId: string; fields: unknown }[] = [];
  const key = "synthetic-credential";
  const userText = "后天有什么安排";
  const endpoint = { model: "synthetic-model", baseUrl: "https://provider.invalid/v1", apiKey: key };
  const logger = {
    info(event: string, requestId: string, _module: string, fields?: unknown) { events.push({ event, requestId, fields }); },
    warn() {}, error() {},
  };
  let calls = 0;
  const gateway = createOpenAiGateway({ chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint, logger,
    assistantProvider: { diagnostics }, fetchFn: async (_url, init) => {
      calls++;
      expect(JSON.parse(init.body).stream).toBe(false);
      return Response.json({ model: "fixture-returned-model", choices: [{ finish_reason: "stop", message: { content: '{"action":"none"}' } }] });
    } });
  const { controller } = openEnv(gateway, { assistantTiming: diagnostics, logger });
  boot(controller);
  const reply = await controller.sendMessage(userText);
  expect(calls).toBe(1);
  expect(reply).toMatchObject({ text: "这次没有执行操作。" });
  const timing = events.filter(row => row.event.endsWith("_timing"));
  if (!diagnostics) {
    expect(timing).toEqual([]);
    return;
  }
  expect(timing).toMatchObject([
    { event: "assistant_tool_request_timing", fields: { last_stage: "parsed", outcome: "parsed",
      preparation_ms: expect.any(Number), response_headers_ms: expect.any(Number), first_body_chunk_ms: expect.any(Number),
      body_read_ms: expect.any(Number), parse_ms: expect.any(Number), elapsed_ms: expect.any(Number) } },
    { event: "assistant_tool_turn_timing", fields: { send_message_ms: expect.any(Number), post_response_local_ms: expect.any(Number) } },
  ]);
  expect(timing[0]?.requestId).toBe(timing[1]?.requestId);
  for (const value of [key, userText, "fixture-returned-model", "provider.invalid", "authorization", "finish_reason"]) {
    expect(JSON.stringify(timing)).not.toContain(value);
  }
});

it("keeps the timeout and last stage visible when the diagnostic-enabled adapter waits for headers", async () => {
  const events: { event: string; fields: unknown }[] = [];
  const logger = { info(event: string, _id: string, _module: string, fields?: unknown) { events.push({ event, fields }); },
    warn() {}, error() {} };
  const key = "fixture-key";
  const endpoint = { model: "synthetic-model", baseUrl: "https://provider.invalid/v1", apiKey: key };
  let calls = 0;
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    timeoutMs: 20, assistantProvider: { diagnostics: true }, fetchFn: async (_url, init) => {
      calls++;
      return new Promise<Response>((_resolve, reject) => init.signal.addEventListener("abort",
        () => reject(new DOMException("synthetic", "AbortError")), { once: true }));
    } });
  const { controller } = openEnv(gateway);
  boot(controller);
  await expect(controller.sendMessage("后天有什么安排")).resolves.toMatchObject({
    text: "助手请求超时，这次没有执行操作。", cards: [], financialReminder: { title: "手动设置财务提醒" },
  });
  expect(calls).toBe(1);
  const event = events.find(row => row.event === "assistant_tool_request_timing");
  expect(event).toMatchObject({ fields: { outcome: "timeout", last_stage: "prepared", elapsed_ms: expect.any(Number) } });
  expect(event?.fields).not.toHaveProperty("response_headers_ms");
});
