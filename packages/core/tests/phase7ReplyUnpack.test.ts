import { describe, expect, it } from "vitest";
import {
  REASON,
  domainError,
  err,
  ok,
  runAssistantTurn,
  unpackAssistantReply,
  type AiGatewayPort,
  type StreamChatRequest,
  type StreamChatResult,
} from "../src/index";
import { PERIOD, personalBook } from "./ledgerFixture";

function gateway(text: string): AiGatewayPort & { errors: string[] } {
  const errors: string[] = [];
  return {
    errors,
    async streamChat(_request: StreamChatRequest) {
      const chat: StreamChatResult = {
        text,
        finishReason: "stop",
        reasoningChars: 0,
        outChars: text.length,
        inChars: 4,
        durationMs: 3,
        httpStatus: 200,
        model: "chat-fixture",
        gear: "low",
        truncated: false,
      };
      return ok(chat);
    },
    async extractVision() {
      return err(domainError(REASON.gatewayFailed, "unused"));
    },
    async testModelConnection() {
      return err(domainError(REASON.gatewayFailed, "network"));
    },
  };
}

describe("phase 7 plain assistant replies", () => {
  it("keeps plain Chinese and markdown instead of swallowing them", () => {
    const plain = unpackAssistantReply("你好，直接说你要查的事。");
    expect(plain.truncated).toBe(false);
    expect(plain.say).toBe("你好，直接说你要查的事。");
    expect(plain.draftCards).toEqual([]);
    expect(plain.actions).toEqual([]);
    const markdown = unpackAssistantReply("**本月结论**\n- 午饭 18.00");
    expect(markdown.truncated).toBe(false);
    expect(markdown.say).toContain("本月结论");
  });

  it("unpacks a fenced json draft and still refuses a truncated card", () => {
    const fenced = unpackAssistantReply('```json\n{"say":"请确认","draftCards":[{"title":"午饭","amountMinor":3800,"workspaceType":null}],"suggestedWorkspaceType":null}\n```');
    expect(fenced.truncated).toBe(false);
    expect(fenced.say).toBe("请确认");
    expect(fenced.draftCards).toEqual([{ title: "午饭", amountMinor: 3800, workspaceType: null }]);
    const partial = unpackAssistantReply('{"say":"只展示这句","draftCards":[{"title":"不要执行","actions":[{"type":"post","payload":"go"}]');
    expect(partial.truncated).toBe(true);
    expect(partial.say).toBe("只展示这句");
    expect(partial.draftCards).toEqual([]);
    expect(partial.actions).toEqual([]);
  });

  it("does not succeed when the unpacked reply has no say and no cards", async () => {
    const book = personalBook();
    const port = gateway("{}");
    const result = await runAssistantTurn({
      requestId: "req_empty_unpack",
      gear: "low",
      digest: {
        store: book.store,
        actor: book.ctx.actor,
        workspaceId: book.ws.id,
        accrualPeriod: PERIOD,
        rules: [],
        calendar: { year: 2026, month: 12, rules: [], cards: [], agreements: [], workspaceType: "personal", filter: "all" },
        history: [],
        userText: "你好",
      },
      gateway: port,
      logger: book.ctx.logger,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.reasonCode).toBe(REASON.assistantEmpty);
    }
    expect(book.lines.some((line) => line.includes("ai_request_empty"))).toBe(true);
  });
});
