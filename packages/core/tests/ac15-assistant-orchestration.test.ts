import { describe, expect, it } from "vitest";
import {
  ASSISTANT_SYSTEM,
  REASON,
  THINKING_OUTPUT_BUDGET,
  domainError,
  err,
  ok,
  runAssistantTurn,
  type AiGatewayPort,
  type DigestInput,
  type StreamChatRequest,
  type StreamChatResult,
  type ThinkingGear,
} from "../src/index";
import { PERIOD, account, actor, capture, must, personalBook, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

function calendar(type: "personal" | "company"): DigestInput["calendar"] {
  const shared = { year: 2026, month: 12, rules: [], cards: [], agreements: [] };
  return type === "personal"
    ? { ...shared, workspaceType: "personal", filter: "all" }
    : { ...shared, workspaceType: "company", filter: "all" };
}

function digestFor(
  book: { store: MemoryLedgerStore; ws: { id: string; type: "personal" | "company" }; ctx: { actor: DigestInput["actor"] } },
  userText: string,
  history: DigestInput["history"] = [],
): DigestInput {
  return {
    store: book.store,
    actor: book.ctx.actor,
    workspaceId: book.ws.id,
    accrualPeriod: PERIOD,
    rules: [],
    calendar: calendar(book.ws.type),
    history,
    userText,
  };
}

function scripted(script: StreamChatResult[]): AiGatewayPort & { calls: StreamChatRequest[] } {
  const calls: StreamChatRequest[] = [];
  return {
    calls,
    async streamChat(request) {
      calls.push(request);
      const next = script.shift();
      if (!next) {
        return err(domainError(REASON.gatewayFailed, "unexpected"));
      }
      return ok(next);
    },
    async extractVision() {
      return err(domainError(REASON.gatewayFailed, "unused"));
    },
    async testModelConnection() {
      return err(domainError(REASON.gatewayFailed, "network"));
    },
  };
}

function replied(text: string, gear: ThinkingGear, extra: Partial<StreamChatResult> = {}): StreamChatResult {
  return {
    text,
    finishReason: "stop",
    reasoningChars: 0,
    outChars: text.length,
    inChars: 4,
    durationMs: 3,
    httpStatus: 200,
    model: "chat-fixture",
    gear,
    truncated: false,
    ...extra,
  };
}

function companyBook() {
  const ws = workspace("ws-c", "company", "CNY");
  const who = actor("owner", [ws.id]);
  const store = new MemoryLedgerStore();
  store.seed({
    workspaces: [ws],
    accounts: [account({ id: "cash", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 50_000 })],
  });
  return { store, ws, ...capture(who) };
}

describe("assistant orchestration", () => {
  it("rejects an empty request id before L0 and writes nothing", async () => {
    const book = personalBook();
    const gateway = scripted([]);
    const result = await runAssistantTurn({
      requestId: "  ",
      gear: "high",
      digest: digestFor(book, "好的"),
      gateway,
      logger: book.ctx.logger,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.reasonCode).toBe(REASON.missingRequestId);
    }
    expect(gateway.calls).toHaveLength(0);
    expect(book.lines).toEqual([]);
  });

  it("answers confirmations on L0 without the gateway or the ledger", async () => {
    const store = new MemoryLedgerStore();
    const who = actor("owner", ["missing"]);
    const captured = capture(who, "req-l0");
    const gateway = scripted([]);
    for (const word of ["好的", "谢谢"]) {
      const result = await runAssistantTurn({
        requestId: "req-l0",
        gear: "high",
        digest: {
          store,
          actor: who,
          workspaceId: "missing",
          rules: [],
          calendar: calendar("personal"),
          history: [],
          userText: word,
        },
        gateway,
        logger: captured.ctx.logger,
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.route).toBe("L0");
        expect(result.value.say).toBe("收到。");
        expect(result.value.draftCards).toEqual([]);
      }
    }
    expect(gateway.calls).toHaveLength(0);
    expect(captured.lines).toEqual([]);
  });

  it("injects the digest and returns say plus draft cards", async () => {
    const book = personalBook();
    const payload = JSON.stringify({
      say: "本月已记。",
      draftCards: [{ title: "午饭", amountMinor: 1800, workspaceType: "personal" }],
      actions: [{ type: "open", payload: "month" }],
      suggestedWorkspaceType: null,
    });
    const gateway = scripted([replied(payload, "high")]);
    const result = await runAssistantTurn({
      requestId: "req-l2",
      gear: "high",
      digest: digestFor(book, "这个月花了多少", [{ role: "user", text: "历史已记" }]),
      gateway,
      logger: book.ctx.logger,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.route).toBe("L2");
      expect(result.value.say).toBe("本月已记。");
      expect(result.value.draftCards).toEqual([{ title: "午饭", amountMinor: 1800, workspaceType: "personal" }]);
      expect(result.value.actions).toEqual([{ type: "open", payload: "month" }]);
      expect(result.value.truncated).toBe(false);
      expect(result.value.crossWorkspaceAlert).toBeNull();
    }
    const sent = gateway.calls[0];
    expect(sent?.gear).toBe("high");
    expect(sent?.maxOutputTokens).toBe(THINKING_OUTPUT_BUDGET.high);
    expect(sent?.messages[0]?.content).toBe(ASSISTANT_SYSTEM);
    expect(sent?.messages[0]?.content).not.toContain("这个月花了多少");
    expect(sent?.messages[0]?.content).not.toContain("历史已记");
    expect(sent?.messages[1]?.content).toContain("<ledger_digest>");
    expect(sent?.messages[1]?.content).toContain("net_worth=");
    expect(sent?.messages[1]?.content).toContain("liability=");
    expect(sent?.messages[1]?.content).toContain("subscription_monthly=");
    expect(sent?.messages[1]?.content).toContain("这个月花了多少");
    expect(sent?.messages[1]?.content).toContain("历史已记");
  });

  it("retries one burned answer with gear off and does not keep the downgrade", async () => {
    const book = personalBook();
    const gateway = scripted([
      replied("", "high", { finishReason: "length", reasoningChars: 9, outChars: 0, truncated: true }),
      replied(JSON.stringify({ say: "补上了" }), "off"),
      replied(JSON.stringify({ say: "仍然高档" }), "high"),
    ]);
    const first = await runAssistantTurn({
      requestId: "req-retry",
      gear: "high",
      digest: digestFor(book, "再试一次"),
      gateway,
      logger: book.ctx.logger,
    });
    expect(first.ok && first.value.say).toBe("补上了");
    expect(gateway.calls[0]?.gear).toBe("high");
    expect(gateway.calls[0]?.maxOutputTokens).toBe(THINKING_OUTPUT_BUDGET.high);
    expect(gateway.calls[1]?.gear).toBe("off");
    expect(gateway.calls[1]?.maxOutputTokens).toBe(THINKING_OUTPUT_BUDGET.off);
    expect(book.lines.filter((line) => line.includes("ai_request_retry"))).toHaveLength(1);
    const again = await runAssistantTurn({
      requestId: "req-again",
      gear: "high",
      digest: digestFor(book, "下一问仍用高档"),
      gateway,
      logger: book.ctx.logger,
    });
    expect(again.ok && again.value.say).toBe("仍然高档");
    expect(gateway.calls[2]?.gear).toBe("high");
    expect(gateway.calls[2]?.maxOutputTokens).toBe(THINKING_OUTPUT_BUDGET.high);
  });

  it("logs ai_request_empty when the retry is still blank and leaves history untouched", async () => {
    const book = personalBook();
    const history: DigestInput["history"] = [{ role: "user", text: "昨天问过" }];
    const gateway = scripted([
      replied("", "high", { finishReason: "length", reasoningChars: 4, outChars: 0 }),
      replied("", "off", { finishReason: "stop", reasoningChars: 0, outChars: 0 }),
    ]);
    const result = await runAssistantTurn({
      requestId: "req-empty-15",
      gear: "medium",
      digest: digestFor(book, "还是空的", history),
      gateway,
      logger: book.ctx.logger,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.reasonCode).toBe(REASON.assistantEmpty);
      expect(result.error.message).toContain("req-empty-15");
    }
    expect(history).toEqual([{ role: "user", text: "昨天问过" }]);
    expect(book.lines.filter((line) => line.includes("ai_request_empty"))).toHaveLength(1);
    expect(book.lines.join("\n")).not.toContain("这次没有生成可用回复");
    expect(gateway.calls).toHaveLength(2);
    expect(gateway.calls[0]?.maxOutputTokens).toBe(THINKING_OUTPUT_BUDGET.medium);
    expect(gateway.calls[1]?.gear).toBe("off");
    expect(gateway.calls[1]?.maxOutputTokens).toBe(THINKING_OUTPUT_BUDGET.off);
    expect(book.lines.filter((line) => line.includes("ai_request_retry"))).toHaveLength(1);
  });

  it("forwards stream fragments and logs one retry plus one empty when the retry stays blank", async () => {
    const book = personalBook();
    const seen: string[] = [];
    let step = 0;
    const gateway: AiGatewayPort = {
      async streamChat(request) {
        const burned = step === 0;
        step += 1;
        request.onDelta?.({
          text: burned ? "片" : "段",
          reasoningChars: burned ? 4 : 0,
          outChars: 1,
        });
        book.ctx.logger.info("ai_request_done", request.requestId, "mobile.ai", {
          mode: "chat",
          out_chars: 0,
          reasoning_chars: burned ? 4 : 0,
          finish_reason: burned ? "length" : "stop",
          gear: request.gear,
        });
        return ok(
          replied("", request.gear, {
            finishReason: burned ? "length" : "stop",
            reasoningChars: burned ? 4 : 0,
            outChars: 0,
          }),
        );
      },
      async extractVision() {
        return err(domainError(REASON.gatewayFailed, "unused"));
      },
      async testModelConnection() {
        return err(domainError(REASON.gatewayFailed, "network"));
      },
    };
    const result = await runAssistantTurn({
      requestId: "req-chain",
      gear: "high",
      digest: digestFor(book, "烧空后再空"),
      gateway,
      logger: book.ctx.logger,
      onDelta: (delta) => seen.push(delta.text),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.reasonCode).toBe(REASON.assistantEmpty);
      expect(result.error.message).toContain("req-chain");
    }
    expect(seen).toEqual(["片", "段"]);
    expect(step).toBe(2);
    expect(book.lines.filter((line) => line.includes("ai_request_empty"))).toHaveLength(1);
    expect(book.lines.filter((line) => line.includes("ai_request_retry"))).toHaveLength(1);
    expect(book.lines.filter((line) => line.includes("ai_request_done"))).toHaveLength(2);
  });

  it("keeps only the closed say when the JSON is cut off", async () => {
    const book = personalBook();
    const raw = '{"say":"只留下这句话","draftCards":[{"title":"坏卡","amountMinor":1}],"actions":[{"type":"post","payload":"go"}]';
    const gateway = scripted([replied(raw, "low")]);
    const result = await runAssistantTurn({
      requestId: "req-cut",
      gear: "low",
      digest: digestFor(book, "半截回复"),
      gateway,
      logger: book.ctx.logger,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.say).toBe("只留下这句话");
      expect(result.value.draftCards).toEqual([]);
      expect(result.value.actions).toEqual([]);
      expect(result.value.truncated).toBe(true);
    }
    expect(gateway.calls[0]?.maxOutputTokens).toBe(THINKING_OUTPUT_BUDGET.low);
  });

  it("returns a cross-workspace alert and does not switch the ledger", async () => {
    const book = companyBook();
    const before = must(book.store.listEntries(book.ctx.actor, book.ws.id)).length;
    const payload = JSON.stringify({
      say: "这笔更像个人账。",
      suggestedWorkspaceType: "personal",
      draftCards: [{ title: "餐", amountMinor: 100, workspaceType: "personal" }],
      actions: [],
    });
    const gateway = scripted([replied(payload, "high")]);
    const result = await runAssistantTurn({
      requestId: "req-cross",
      gear: "high",
      digest: digestFor(book, "这张票记到哪"),
      gateway,
      logger: book.ctx.logger,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.crossWorkspaceAlert?.suggestedWorkspaceType).toBe("personal");
      expect(result.value.crossWorkspaceAlert?.message).toContain("没有切换");
      expect(result.value.crossWorkspaceAlert?.message).toContain("转交");
    }
    expect(must(book.store.getWorkspace(book.ctx.actor, book.ws.id)).type).toBe("company");
    expect(must(book.store.listEntries(book.ctx.actor, book.ws.id))).toHaveLength(before);
  });
});
