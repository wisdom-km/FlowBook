export type FlowTab = "ai" | "ledger" | "books" | "assets";

export interface BackNavState {
  readonly drawerOpen?: boolean;
  readonly cardOpen: boolean;
  readonly switchOpen: boolean;
  readonly calendarOpen: boolean;
  readonly overlayDepth: number;
  readonly stackDepth: number;
  readonly tab: FlowTab;
  readonly exitArmedAt: number | null;
}

export type BackNavEffect =
  | { readonly type: "close-drawer" }
  | { readonly type: "close-card" }
  | { readonly type: "close-switch" }
  | { readonly type: "close-calendar" }
  | { readonly type: "pop-overlay" }
  | { readonly type: "pop-stack" }
  | { readonly type: "show-ai" }
  | { readonly type: "arm-exit" }
  | { readonly type: "exit-app" };

export interface BackNavDecision {
  readonly handled: true;
  readonly effect: BackNavEffect;
  readonly exitArmedAt: number | null;
}

export const EXIT_WINDOW_MS = 2000;

export function decideHardwareBack(state: BackNavState, now: number): BackNavDecision {
  if (state.drawerOpen === true) {
    return { handled: true, effect: { type: "close-drawer" }, exitArmedAt: null };
  }
  if (state.cardOpen) {
    return { handled: true, effect: { type: "close-card" }, exitArmedAt: null };
  }
  if (state.switchOpen) {
    return { handled: true, effect: { type: "close-switch" }, exitArmedAt: null };
  }
  if (state.calendarOpen) {
    return { handled: true, effect: { type: "close-calendar" }, exitArmedAt: null };
  }
  if (state.overlayDepth > 0) {
    return { handled: true, effect: { type: "pop-overlay" }, exitArmedAt: null };
  }
  if (state.stackDepth > 0) {
    return { handled: true, effect: { type: "pop-stack" }, exitArmedAt: null };
  }
  if (state.tab !== "ai") {
    return { handled: true, effect: { type: "show-ai" }, exitArmedAt: null };
  }
  if (state.exitArmedAt !== null && now - state.exitArmedAt <= EXIT_WINDOW_MS) {
    return { handled: true, effect: { type: "exit-app" }, exitArmedAt: null };
  }
  return { handled: true, effect: { type: "arm-exit" }, exitArmedAt: now };
}
