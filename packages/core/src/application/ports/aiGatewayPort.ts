import type { PersonalPostingReview } from "../assistant/personalPostingTool";
import type { FinancePeriod, FinanceQueryKind } from "../assistant/financeTool";
import type { DomainError, Result } from "../../domain/result";

export type ThinkingGear = "off" | "low" | "medium" | "high";

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface StreamDelta {
  readonly text: string;
  readonly reasoningText?: string;
  readonly reasoningChars: number;
  readonly outChars: number;
}

export interface StreamChatRequest {
  readonly requestId: string;
  readonly messages: readonly ChatMessage[];
  readonly gear: ThinkingGear;
  readonly maxOutputTokens: number;
  readonly onDelta?: (delta: StreamDelta) => void;
}

export interface StreamChatResult {
  readonly text: string;
  readonly reasoningText?: string;
  readonly finishReason: string | null;
  readonly reasoningChars: number;
  readonly outChars: number;
  readonly inChars: number;
  readonly durationMs: number;
  readonly httpStatus: number | null;
  readonly model: string;
  readonly gear: ThinkingGear;
  readonly truncated: boolean;
}

export interface VisionImageInput {
  readonly mimeType: string;
  readonly base64: string;
}

export interface VisionExtractRequest {
  readonly requestId: string;
  readonly image: VisionImageInput;
  readonly schema: "personal" | "company";
}

export interface VisionExtractResult {
  readonly rawText: string;
}

export interface ModelProbeRequest {
  readonly requestId: string;
  readonly role: "chat" | "vision";
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey: string;
}

export interface ModelProbeSuccess {
  readonly durationMs: number;
  readonly httpStatus: number;
}

export interface AiGatewayPort {
  verifyPersonalPosting?(request: {
    readonly requestId: string;
    readonly text: string;
    readonly remainingMs: number;
  }): Promise<PersonalPostingReview | null>;
  proposeAssistantTool?(request: {
    readonly requestId: string;
    readonly text: string;
    readonly accountReferences?: readonly string[];
    readonly creditReferences?: readonly string[];
    readonly recentAccountReference?: string;
    readonly recentPostingDirection?: "income" | "expense" | "repayment";
    readonly recentFinanceQuery?: {
      readonly queryKind: FinanceQueryKind;
      readonly period?: FinancePeriod;
      readonly pendingAccount?: true;
      readonly accountReferences?: readonly string[];
    };
    readonly previousReminderList?: "day";
    readonly recentReminderReference?: string;
    readonly recentReminderState?: "active" | "fired" | "cancelled";
    readonly sentAt?: string;
    readonly timeZone?: string;
  }): AsyncIterable<AssistantToolFrame>;
  streamChat(request: StreamChatRequest): Promise<Result<StreamChatResult, DomainError>>;
  extractVision(request: VisionExtractRequest): Promise<Result<VisionExtractResult, DomainError>>;
  testModelConnection(request: ModelProbeRequest): Promise<Result<ModelProbeSuccess, DomainError>>;
}

export type AssistantToolFrame =
  | { readonly type: "failure"; readonly reason: "timeout" | "transport" | "rate_limit" }
  | { readonly type: "start"; readonly transport: "native" | "json"; readonly name?: string }
  | { readonly type: "chunk"; readonly index: number; readonly text: string }
  | { readonly type: "complete" };
