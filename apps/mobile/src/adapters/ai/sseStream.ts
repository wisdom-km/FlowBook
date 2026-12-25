import { readFinishReason } from "@flowbook/core";

export interface SseSnapshot {
  readonly text: string;
  readonly reasoningText: string;
  readonly reasoningChars: number;
  readonly outChars: number;
  readonly finishReason: string | null;
}

export interface SseAccumulator {
  push(chunk: string): void;
  finish(): SseSnapshot;
}

interface SseState {
  buffer: string;
  text: string;
  reasoningText: string;
  reasoningChars: number;
  outChars: number;
  finishReason: string | null;
  lastEmit: number;
  hasEmitted: boolean;
  dirty: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function snapshot(state: SseState): SseSnapshot {
  return {
    text: state.text,
    reasoningText: state.reasoningText,
    reasoningChars: state.reasoningChars,
    outChars: state.outChars,
    finishReason: state.finishReason,
  };
}

function dataPayload(line: string): string | null {
  if (line.startsWith(":")) {
    return null;
  }
  if (!line.startsWith("data:")) {
    return null;
  }
  const rest = line.slice(5);
  return rest.startsWith(" ") ? rest.slice(1) : rest;
}

function applyEvent(state: SseState, payload: string): void {
  if (payload.trim() === "[DONE]") {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return;
    }
    throw error;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.choices)) {
    return;
  }
  const choice = parsed.choices[0];
  if (!isRecord(choice)) {
    return;
  }
  // finish_reason is read before any empty-delta return. JSON null must stay null, not the string "null".
  const finish = readFinishReason(choice.finish_reason);
  if (finish !== null) {
    state.finishReason = finish;
  }
  const delta = isRecord(choice.delta) ? choice.delta : null;
  if (!delta) {
    return;
  }
  const content = typeof delta.content === "string" ? delta.content : "";
  const reasoning =
    typeof delta.reasoning_content === "string"
      ? delta.reasoning_content
      : typeof delta.reasoning === "string"
        ? delta.reasoning
        : "";
  if (content.length > 0) {
    state.text += content;
    state.outChars += content.length;
    state.dirty = true;
  }
  if (reasoning.length > 0) {
    state.reasoningText += reasoning;
    state.reasoningChars += reasoning.length;
    state.dirty = true;
  }
}

export function createSseAccumulator(options: {
  readonly onDelta: (snapshot: SseSnapshot) => void;
  readonly now?: () => number;
  readonly intervalMs?: number;
}): SseAccumulator {
  const now = options.now ?? (() => Date.now());
  const intervalMs = options.intervalMs ?? 70;
  const state: SseState = {
    buffer: "",
    text: "",
    reasoningText: "",
    reasoningChars: 0,
    outChars: 0,
    finishReason: null,
    lastEmit: 0,
    hasEmitted: false,
    dirty: false,
  };
  const emit = (): void => {
    options.onDelta(snapshot(state));
    state.lastEmit = now();
    state.hasEmitted = true;
    state.dirty = false;
  };
  const maybeEmit = (): void => {
    if (!state.dirty) {
      return;
    }
    if (!state.hasEmitted || now() - state.lastEmit >= intervalMs) {
      emit();
    }
  };
  const handleLine = (line: string): void => {
    const payload = dataPayload(line);
    if (payload === null) {
      return;
    }
    applyEvent(state, payload);
    maybeEmit();
  };
  return {
    push(chunk: string): void {
      state.buffer += chunk;
      let newline = state.buffer.indexOf("\n");
      while (newline >= 0) {
        let line = state.buffer.slice(0, newline);
        state.buffer = state.buffer.slice(newline + 1);
        if (line.endsWith("\r")) {
          line = line.slice(0, -1);
        }
        handleLine(line);
        newline = state.buffer.indexOf("\n");
      }
    },
    finish(): SseSnapshot {
      if (state.buffer.length > 0) {
        handleLine(state.buffer);
        state.buffer = "";
      }
      if (state.dirty) {
        emit();
      }
      return snapshot(state);
    },
  };
}
