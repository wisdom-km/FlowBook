import { expect, it } from "vitest";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv } from "./phase14ScanFixture";

const endpoint = { model: "fixture", baseUrl: "https://provider.invalid/v3", apiKey: "fixture-key" };
const encoder = new TextEncoder();
const part = (delta: object, finish_reason: string | null = null) =>
  `data: ${JSON.stringify({ model: "fixture-resolved", choices: [{ index: 0, delta, finish_reason }] })}\r\n\r\n`;
const done = "data: [DONE]\r\n\r\n";
const stopped = part({}, "stop");
const claim = "明早九点叫我查到账";
const reply = JSON.stringify({ action: "reminder.create", source: "明早九点", title: "查到账", claim, commitment: "explicit" });
const sseHeaders = { "content-type": "text/event-stream; charset=utf-8" };

function setup(makeResponse: () => Response, timeoutMs = 10_000) {
  const calls: Record<string, unknown>[] = [];
  const diagnostics: unknown[] = [];
  const logger = { info(event: string, _id: string, _module: string, fields: unknown) {
    if (event === "assistant_tool_request_timing") diagnostics.push(fields);
  }, warn() {}, error() {} };
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json-stream" }, vision: endpoint,
    assistantProvider: { diagnostics: true }, timeoutMs, fetchFn: async (_url, init) => {
      calls.push(JSON.parse(init.body));
      return makeResponse();
    } });
  const env = openEnv(gateway);
  boot(env.controller);
  return { ...env, calls, diagnostics };
}

it("handles split UTF-8 and frames, ignores think deltas and writes only after stop and DONE", async () => {
  let writer!: ReadableStreamDefaultController<Uint8Array>;
  let sent!: () => void;
  const began = new Promise<void>(resolve => { sent = resolve; });
  const { controller, calls, diagnostics } = setup(() => new Response(new ReadableStream<Uint8Array>({
    start(out) { writer = out; sent(); },
  }), { headers: sseHeaders }));
  const pending = controller.sendMessage(claim);
  await began;
  const initial = encoder.encode(": heartbeat\r\n\r\n" + part({ reasoning_content: "fixture private thought" }) +
    part({ content: reply.slice(0, 35) }) + part({ content: reply.slice(35) }) + stopped);
  for (const byte of initial) writer.enqueue(new Uint8Array([byte]));
  expect(controller.localReminders("2026-12")).toEqual([]);
  writer.enqueue(encoder.encode(done));
  writer.close();
  await pending;
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ stream: true });
  expect(calls[0]).not.toHaveProperty("thinking");
  expect(controller.localReminders("2026-12")).toMatchObject([{ title: "查到账", time: "09:00" }]);
  expect(diagnostics).toMatchObject([{ first_body_chunk_ms: expect.any(Number), first_content_ms: expect.any(Number),
    parameters_complete_ms: expect.any(Number) }]);
  expect(JSON.stringify(diagnostics)).not.toContain("fixture private thought");
  expect(JSON.stringify(diagnostics)).not.toContain(claim);
});

it.each([
  part({ content: reply }) + stopped,
  part({ content: reply }) + done,
  part({ content: reply }) + part({}, "length") + done,
  part({ content: reply }) + "data: invalid\n\n" + stopped + done,
  part({ reasoning_content: reply }) + stopped + done,
  part({ content: reply.replace('"commitment":', '"commitment":"explicit","commitment":') }) + stopped + done,
])("rejects incomplete or invalid streamed proposals", async body => {
  const { controller, calls } = setup(() => new Response(body, { headers: sseHeaders }));
  await controller.sendMessage(claim);
  expect(calls).toHaveLength(1);
  expect(controller.localReminders("2026-12")).toEqual([]);
});

it("times out after partial SSE with no retry or write even if the reader ignores fetch cancellation", async () => {
  let cancelled = false;
  const { controller, calls, diagnostics } = setup(() => new Response(new ReadableStream<Uint8Array>({
    start(out) { out.enqueue(encoder.encode(part({ reasoning_content: "fixture private thought" }))); },
    cancel() { cancelled = true; },
  }), { headers: sseHeaders }), 25);
  const answer = await controller.sendMessage(claim);
  expect(answer).toMatchObject({ text: expect.stringContaining("超时") });
  expect(calls).toHaveLength(1);
  expect(cancelled).toBe(true);
  expect(diagnostics).toMatchObject([{ outcome: "timeout", last_stage: "first_body_chunk" }]);
  expect(controller.localReminders("2026-12")).toEqual([]);
});
