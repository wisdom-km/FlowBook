import { describe, expect, it } from "vitest";
import {
  REASON,
  domainError,
  err,
  ok,
  BANK_PRESETS,
  VALUATION_PRESETS,
  findAssetPreset,
  findBankPreset,
  runAssistantTurn,
  searchValuationPresets,
  summarizeDayFlow,
  unpackAssistantReply,
  type AiGatewayPort,
  type AppLogger,
  type DayFlowEntry,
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

  it("treats an unclosed json fence as truncated and keeps a card when say is missing", () => {
    const open = unpackAssistantReply('```json\n{"say":"已记拿铁","draftCards":[{"title":"不要执行"');
    expect(open.truncated).toBe(true);
    expect(open.say).toBe("已记拿铁");
    expect(open.draftCards).toEqual([]);
    expect(open.actions).toEqual([]);
    const prose = unpackAssistantReply("```\n这是说明，不是记账卡");
    expect(prose.truncated).toBe(false);
    expect(prose.say).toBe("```\n这是说明，不是记账卡");
    const card = unpackAssistantReply('{"draftCards":[{"title":"午饭","amountMinor":3800,"workspaceType":null}]}');
    expect(card.truncated).toBe(false);
    expect(card.say).toBe("请确认这笔记账草稿。");
    expect(card.draftCards).toEqual([{ title: "午饭", amountMinor: 3800, workspaceType: null }]);
  });

  it("nets a day in core: voids drop out, refunds cut expense, and a wash is zero", () => {
    const date = "2026-12-25";
    const row = (patch: Partial<DayFlowEntry> & Pick<DayFlowEntry, "entryKind" | "debitBaseMinor">): DayFlowEntry => ({
      txDate: date,
      approvalStatus: "posted",
      categoryKind: "expense",
      source: null,
      ...patch,
    });
    const day = summarizeDayFlow(
      [
        row({ entryKind: "standard", debitBaseMinor: 1000 }),
        row({ entryKind: "standard", approvalStatus: "voided", debitBaseMinor: 5000 }),
        row({ entryKind: "void", debitBaseMinor: 700 }),
        row({ entryKind: "refund", debitBaseMinor: 300 }),
        row({ entryKind: "transfer", categoryKind: null, debitBaseMinor: 9000 }),
        row({ entryKind: "lending", categoryKind: null, debitBaseMinor: 4000 }),
        row({ entryKind: "standard", categoryKind: "income", debitBaseMinor: 2500 }),
        row({ txDate: "2026-12-24", entryKind: "standard", debitBaseMinor: 100 }),
      ],
      date,
    );
    expect(day.expenseMinor).toBe(700);
    expect(day.incomeMinor).toBe(2500);
    const wash = summarizeDayFlow(
      [row({ entryKind: "standard", debitBaseMinor: 400 }), row({ entryKind: "refund", debitBaseMinor: 400 })],
      date,
    );
    expect(wash.expenseMinor).toBe(0);
    expect(wash.incomeMinor).toBe(0);
    expect(Object.is(wash.expenseMinor, -0)).toBe(false);
  });

  it("returns thinking without writing the chain, and keeps valuation presets beside the banks", async () => {
    const secret = "思维链正文不应进日志";
    const seen: string[] = [];
    const logger: AppLogger = {
      info(_event, _requestId, _module, fields) {
        seen.push(JSON.stringify(fields ?? {}));
      },
      warn(_event, _requestId, _module, fields) {
        seen.push(JSON.stringify(fields ?? {}));
      },
      error(_event, _requestId, _module, fields) {
        seen.push(JSON.stringify(fields ?? {}));
      },
    };
    const book = personalBook();
    const digest = {
      store: book.store,
      actor: book.ctx.actor,
      workspaceId: book.ws.id,
      accrualPeriod: PERIOD,
      rules: [],
      calendar: { year: 2026, month: 12, rules: [], cards: [], agreements: [], workspaceType: "personal" as const, filter: "all" as const },
      history: [],
      userText: "记一笔午饭",
    };
    const chat = (text: string): StreamChatResult => ({
      text,
      reasoningText: secret,
      finishReason: "stop",
      reasoningChars: secret.length,
      outChars: text.trim().length,
      inChars: 4,
      durationMs: 2500,
      httpStatus: 200,
      model: "chat-fixture",
      gear: "low",
      truncated: false,
    });
    const port = (text: string): AiGatewayPort => ({
      async streamChat(_request: StreamChatRequest) {
        return ok(chat(text));
      },
      async extractVision() {
        return err(domainError(REASON.gatewayFailed, "unused"));
      },
      async testModelConnection() {
        return err(domainError(REASON.gatewayFailed, "network"));
      },
    });
    const result = await runAssistantTurn({ requestId: "req_think", gear: "low", digest, gateway: port("已记下午饭"), logger });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.thinking).toBe(secret);
      expect(result.value.thoughtSeconds).toBe(3);
    }
    const blank = await runAssistantTurn({ requestId: "req_think_blank", gear: "low", digest, gateway: port("  "), logger });
    expect(blank.ok).toBe(false);
    expect(seen.join("\n")).not.toContain(secret);
    expect(seen.join("\n")).toContain("reasoning_chars");
    expect(BANK_PRESETS).toHaveLength(34);
    expect(VALUATION_PRESETS).toHaveLength(10);
    expect(searchValuationPresets("黄金").some((item) => item.code === "gold")).toBe(true);
    expect(searchValuationPresets("期权").some((item) => item.code === "options")).toBe(true);
    expect(findAssetPreset("gold")?.subtype).toBe("precious_metal");
    expect(findBankPreset("gold")).toBeNull();
    expect(findAssetPreset("icbc")?.name).toBe("工商银行");
  });
});
