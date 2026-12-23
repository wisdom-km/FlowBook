import { describe, expect, it } from "vitest";
import { LogLine, THINKING_OUTPUT_BUDGET, type AppLogger, type LogFields, type StreamChatRequest } from "@flowbook/core";
import { createOpenAiGateway, type GatewayFetch } from "../src/adapters/ai/openAiGateway";
import { createSseAccumulator } from "../src/adapters/ai/sseStream";

const NOW = "2026-12-24T00:00:00.000Z";

function recorder(): { logger: AppLogger; lines: string[] } {
  const lines: string[] = [];
  const write =
    (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      lines.push(LogLine.format({ timestamp: NOW, level, event, requestId, module, fields }));
    };
  return { lines, logger: { info: write("INFO"), warn: write("WARN"), error: write("ERROR") } };
}

function endpoint(model: string) {
  return { baseUrl: "https://example.invalid/v1", model, apiKey: "zz-apikey" };
}

function chatRequest(gear: StreamChatRequest["gear"], content = "hi"): StreamChatRequest {
  return {
    requestId: "req-gw",
    messages: [{ role: "user", content }],
    gear,
    maxOutputTokens: THINKING_OUTPUT_BUDGET[gear],
  };
}

function sse(chunks: readonly string[], status = 200): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    }),
    { status },
  );
}

function okChunk(text: string): Response {
  return sse([`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}},"finish_reason":"stop"}]}\n\n`]);
}

describe("openai gateway contract", () => {
  it("joins split SSE chunks, keeps JSON null off the text, and throttles at 70ms", () => {
    const part1 = 'data: {"choices":[{"delta":{"content":"甲';
    const part2 = '乙","reasoning_content":"思维"},"finish_reason":null}]}\n';
    const part3 = ": keep-alive\n\n";
    const part4 = 'data: {"choices":[{"delta":{"content":null},"finish_reason":"stop"}]}\n';
    const part5 = "data: [DONE]\n";
    const joined = createSseAccumulator({ onDelta: () => undefined });
    joined.push(part1);
    joined.push(part2 + part3);
    joined.push(part4 + part5);
    const snap = joined.finish();
    expect(snap.text).toBe("甲乙");
    expect(snap.text).not.toContain("null");
    expect(snap.outChars).toBe(2);
    expect(snap.reasoningChars).toBe(2);
    expect(snap.finishReason).toBe("stop");

    let now = 0;
    const seen: string[] = [];
    const timed = createSseAccumulator({ now: () => now, onDelta: (item) => seen.push(item.text) });
    const line = (content: string): string => `data: {"choices":[{"delta":{"content":"${content}"},"finish_reason":null}]}\n`;
    timed.push(line("A"));
    timed.push(line("B"));
    now = 69;
    timed.push(line("C"));
    expect(seen).toEqual(["A"]);
    now = 70;
    timed.push(line("D"));
    timed.push(line("E"));
    expect(timed.finish().text).toBe("ABCDE");
    expect(seen).toEqual(["A", "ABCD", "ABCDE"]);
  });

  it("streams split chunks through the gateway and forwards the output budget", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchFn: GatewayFetch = async (_url, init) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return sse(['data: {"choices":[{"delta":{"content":"甲"},"finish_reason":null}]}\n', 'data: {"choices":[{"delta":{"content":"乙"},"finish_reason":"stop"}]}\n']);
    };
    const { logger, lines } = recorder();
    const gateway = createOpenAiGateway({ chat: endpoint("chat-fixture"), vision: endpoint("vision-fixture"), logger, fetchFn, now: () => 5 });
    const result = await gateway.streamChat(chatRequest("off", "预算"));
    expect(result.ok && result.value.text).toBe("甲乙");
    expect(result.ok && result.value.finishReason).toBe("stop");
    expect(bodies[0]?.max_tokens).toBe(3072);
    expect(bodies[0]?.reasoning_effort).toBeUndefined();
    expect(lines.join("\n")).not.toContain("甲乙");
    expect(lines.some((line) => line.includes("ai_request_done"))).toBe(true);
  });

  it("caches an HTTP 400 thinking-parameter downgrade only for that endpoint and model", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    const fetchFn: GatewayFetch = async (_url, init) => {
      calls += 1;
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      if (calls === 1) {
        return new Response("no", { status: 400 });
      }
      return okChunk("ok");
    };
    const { logger } = recorder();
    const gateway = createOpenAiGateway({ chat: endpoint("chat-400"), vision: endpoint("vision-fixture"), logger, fetchFn, now: () => 1 });
    const first = await gateway.streamChat(chatRequest("high"));
    expect(first.ok && first.value.text).toBe("ok");
    const second = await gateway.streamChat(chatRequest("high"));
    expect(second.ok).toBe(true);
    expect(bodies[0]?.reasoning_effort).toBe("high");
    expect(bodies[0]?.max_tokens).toBe(8192);
    expect(bodies[1]?.reasoning_effort).toBeUndefined();
    expect(bodies[1]?.max_tokens).toBe(8192);
    expect(bodies[2]?.reasoning_effort).toBeUndefined();
    expect(calls).toBe(3);
  });

  it("does not cache a downgrade after HTTP 500, a thrown network error, or a gear-off 400", async () => {
    async function run(fail: () => Response | Promise<Response>): Promise<Array<Record<string, unknown>>> {
      const bodies: Array<Record<string, unknown>> = [];
      let calls = 0;
      const fetchFn: GatewayFetch = async (_url, init) => {
        calls += 1;
        bodies.push(JSON.parse(init.body) as Record<string, unknown>);
        if (calls === 1) {
          return fail();
        }
        return okChunk("later");
      };
      const gateway = createOpenAiGateway({
        chat: endpoint("chat-live"),
        vision: endpoint("vision-fixture"),
        logger: recorder().logger,
        fetchFn,
        now: () => 1,
      });
      const failed = await gateway.streamChat(chatRequest("medium"));
      expect(failed.ok).toBe(false);
      const again = await gateway.streamChat(chatRequest("medium"));
      expect(again.ok && again.value.text).toBe("later");
      return bodies;
    }
    const server = await run(() => new Response("down", { status: 500 }));
    expect(server[0]?.reasoning_effort).toBe("medium");
    expect(server[1]?.reasoning_effort).toBe("medium");
    const offline = await run(() => {
      throw new Error("offline");
    });
    expect(offline[0]?.reasoning_effort).toBe("medium");
    expect(offline[1]?.reasoning_effort).toBe("medium");
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    const fetchFn: GatewayFetch = async (_url, init) => {
      calls += 1;
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      if (calls === 1) {
        return new Response("bad", { status: 400 });
      }
      return okChunk("later");
    };
    const gateway = createOpenAiGateway({
      chat: endpoint("chat-off"),
      vision: endpoint("vision-fixture"),
      logger: recorder().logger,
      fetchFn,
      now: () => 1,
    });
    const failed = await gateway.streamChat(chatRequest("off"));
    expect(failed.ok).toBe(false);
    expect(calls).toBe(1);
    const again = await gateway.streamChat(chatRequest("high"));
    expect(again.ok && again.value.text).toBe("later");
    expect(bodies[0]?.reasoning_effort).toBeUndefined();
    expect(bodies[1]?.reasoning_effort).toBe("high");
  });

  it("keeps api keys, prompts, replies, reasoning, amounts, and image bytes out of ai_request logs", async () => {
    const key = "zz-apikey";
    const ask = "ASK9SENT";
    const say = "SAY9SENT";
    const think = "THK9SENT";
    const amount = "AMT9SENT";
    const image = "IMG9SENT";
    const fetchFn: GatewayFetch = async (_url, init) => {
      const body = JSON.parse(init.body) as { stream?: boolean };
      if (body.stream === true) {
        const payload = JSON.stringify({
          choices: [{ delta: { content: say, reasoning_content: think, amount }, finish_reason: "stop" }],
        });
        return sse([`data: ${payload}\n\n`, "data: [DONE]\n"]);
      }
      return Response.json({ choices: [{ message: { content: `{"note":"${amount}"}` }, finish_reason: null }] });
    };
    const { logger, lines } = recorder();
    const gateway = createOpenAiGateway({
      chat: { baseUrl: "https://example.invalid/v1", model: "chat-fixture", apiKey: key },
      vision: { baseUrl: "https://example.invalid/v1", model: "vision-fixture", apiKey: key },
      logger,
      fetchFn,
      now: () => 8,
    });
    const chat = await gateway.streamChat({
      ...chatRequest("low", `${ask} ${amount}`),
      requestId: "req-sentinel",
    });
    const vision = await gateway.extractVision({
      requestId: "req-sentinel",
      schema: "personal",
      image: { mimeType: "image/jpeg", base64: image },
    });
    expect(chat.ok && chat.value.text).toBe(say);
    expect(vision.ok && vision.value.rawText).toContain(amount);
    const logged = lines.filter((line) => line.includes("ai_request_"));
    expect(logged.length).toBeGreaterThan(0);
    const text = logged.join("\n");
    for (const token of [key, ask, say, think, amount, image, "example.invalid", "Bearer"]) {
      expect(text).not.toContain(token);
    }
  });

  it("forwards throttled onDelta text from a split SSE stream", async () => {
    let now = 0;
    const seen: string[] = [];
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"choices":[{"delta":{"content":"甲"},"finish_reason":null}]}\n',
      'data: {"choices":[{"delta":{"content":"乙"},"finish_reason":null}]}\n',
      'data: {"choices":[{"delta":{"content":"丙"},"finish_reason":"stop"}]}\n',
    ];
    const clocks = [0, 69, 140];
    let index = 0;
    const fetchFn: GatewayFetch = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (index >= chunks.length) {
              controller.close();
              return;
            }
            now = clocks[index] ?? 140;
            const piece = chunks[index];
            index += 1;
            if (piece !== undefined) {
              controller.enqueue(encoder.encode(piece));
            }
            await new Promise<void>((resolve) => {
              setTimeout(resolve, 0);
            });
          },
        }),
        { status: 200 },
      );
    const gateway = createOpenAiGateway({
      chat: endpoint("chat-delta"),
      vision: endpoint("vision-fixture"),
      logger: recorder().logger,
      fetchFn,
      now: () => now,
    });
    const result = await gateway.streamChat({
      ...chatRequest("off", "流"),
      onDelta: (delta) => seen.push(delta.text),
    });
    expect(result.ok && result.value.text).toBe("甲乙丙");
    expect(seen).toEqual(["甲", "甲乙丙"]);
  });

  it("logs only ai_request_done when an HTTP 200 stream body is empty", async () => {
    const fetchFn: GatewayFetch = async () =>
      sse(['data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n', "data: [DONE]\n"]);
    const { logger, lines } = recorder();
    const gateway = createOpenAiGateway({
      chat: endpoint("chat-empty"),
      vision: endpoint("vision-fixture"),
      logger,
      fetchFn,
      now: () => 3,
    });
    const result = await gateway.streamChat(chatRequest("off"));
    expect(result.ok && result.value.text).toBe("");
    expect(result.ok && result.value.outChars).toBe(0);
    const logged = lines.filter((line) => line.includes("ai_request_"));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("ai_request_done");
    expect(logged[0]).toContain("out_chars=0");
    expect(logged.join("\n")).not.toContain("ai_request_empty");
  });
});
