import type { WorkspaceType } from "../../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";
import type { AppLogger } from "../../logging/logger";
import { chatQuickReply } from "./chatQuickReply";
import { THINKING_OUTPUT_BUDGET, decideThinkingRetry, unpackAssistantReply } from "./streamReplyParser";
import type { DraftCard, ReplyAction } from "./streamReplyParser";
import { buildLedgerDigest, type DigestInput } from "../digest/ledgerDigest";
import type { AiGatewayPort, StreamChatResult, StreamDelta, ThinkingGear } from "../ports/aiGatewayPort";

const MODULE = "core.assistant";

export interface CrossWorkspaceAlert {
  readonly suggestedWorkspaceType: "personal" | "company";
  readonly message: string;
}

export interface AssistantTurnValue {
  readonly route: "L0" | "L2";
  readonly say: string;
  readonly draftCards: readonly DraftCard[];
  readonly actions: readonly ReplyAction[];
  readonly truncated: boolean;
  readonly thinking: string;
  readonly thoughtSeconds: number;
  readonly crossWorkspaceAlert: CrossWorkspaceAlert | null;
}

export interface AssistantTurnInput {
  readonly requestId: string;
  readonly gear: ThinkingGear;
  readonly digest: DigestInput;
  readonly gateway: AiGatewayPort;
  readonly logger: AppLogger;
  readonly onDelta?: (delta: StreamDelta) => void;
}

function missingRequest(requestId: string): Result<never, DomainError> | null {
  if (requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "缺少 request_id，本次没有调用模型，也没有写日志。"));
  }
  return null;
}

function alertFor(current: WorkspaceType, suggested: "personal" | "company" | null): CrossWorkspaceAlert | null {
  if (suggested === null || suggested === current) {
    return null;
  }
  const name = suggested === "personal" ? "个人" : "公司";
  return {
    suggestedWorkspaceType: suggested,
    message: `这笔记账更像${name}账本。当前账本没有切换。你可以一键转交到另一个账本。`,
  };
}

function thoughtOf(chat: StreamChatResult): { readonly thinking: string; readonly thoughtSeconds: number } {
  return {
    thinking: (chat.reasoningText ?? "").trim(),
    thoughtSeconds: chat.reasoningChars > 0 ? Math.max(1, Math.round(chat.durationMs / 1000)) : 0,
  };
}

function rejectEmpty(input: AssistantTurnInput, chat: StreamChatResult): Result<never, DomainError> {
  input.logger.error("ai_request_empty", input.requestId, MODULE, logFields(chat, chat.gear));
  return err(
    domainError(
      REASON.assistantEmpty,
      `这次没有生成可用回复。请求编号 ${input.requestId}。请换种说法再试一次。`,
    ),
  );
}

function logFields(chat: StreamChatResult, gear: ThinkingGear): {
  mode: "chat";
  model: string;
  duration_ms: number;
  in_chars: number;
  out_chars: number;
  reasoning_chars: number;
  finish_reason: string | null;
  http_status: number | null;
  gear: ThinkingGear;
  truncated: boolean;
} {
  return {
    mode: "chat",
    model: chat.model,
    duration_ms: chat.durationMs,
    in_chars: chat.inChars,
    out_chars: chat.outChars,
    reasoning_chars: chat.reasoningChars,
    finish_reason: chat.finishReason,
    http_status: chat.httpStatus,
    gear,
    truncated: chat.truncated,
  };
}

export async function runAssistantTurn(input: AssistantTurnInput): Promise<Result<AssistantTurnValue, DomainError>> {
  const rejected = missingRequest(input.requestId);
  if (rejected) {
    return rejected;
  }
  const quick = chatQuickReply(input.digest.userText);
  if (quick !== null) {
    return ok({
      route: "L0",
      say: quick,
      draftCards: [],
      actions: [],
      truncated: false,
      thinking: "",
      thoughtSeconds: 0,
      crossWorkspaceAlert: null,
    });
  }
  const digest = buildLedgerDigest(input.digest);
  if (!digest.ok) {
    return err(digest.error);
  }
  const workspace = input.digest.store.getWorkspace(input.digest.actor, input.digest.workspaceId);
  if (!workspace.ok) {
    return err(workspace.error);
  }
  const first = await input.gateway.streamChat({
    requestId: input.requestId,
    messages: digest.value.messages,
    gear: input.gear,
    maxOutputTokens: THINKING_OUTPUT_BUDGET[input.gear],
    onDelta: input.onDelta,
  });
  if (!first.ok) {
    return err(first.error);
  }
  let chat = first.value;
  const retry = decideThinkingRetry({
    text: chat.text,
    finishReason: chat.finishReason,
    reasoningChars: chat.reasoningChars,
  });
  if (retry.retryWithoutThinking) {
    input.logger.warn("ai_request_retry", input.requestId, MODULE, logFields(chat, "off"));
    const second = await input.gateway.streamChat({
      requestId: input.requestId,
      messages: digest.value.messages,
      gear: "off",
      maxOutputTokens: THINKING_OUTPUT_BUDGET.off,
      onDelta: input.onDelta,
    });
    if (!second.ok) {
      return err(second.error);
    }
    chat = second.value;
  }
  if (chat.text.trim().length === 0) {
    return rejectEmpty(input, chat);
  }
  const unpacked = unpackAssistantReply(chat.text);
  if (unpacked.say.trim().length === 0 && unpacked.draftCards.length === 0) {
    return rejectEmpty(input, chat);
  }
  return ok({
    route: "L2",
    say: unpacked.say,
    draftCards: unpacked.draftCards,
    actions: unpacked.actions,
    truncated: unpacked.truncated,
    ...thoughtOf(chat),
    crossWorkspaceAlert: alertFor(workspace.value.type, unpacked.suggestedWorkspaceType),
  });
}
