import type { AppLogger } from "@flowbook/core";
import type { StoredCard } from "./chatThread";

type Simulation = NonNullable<StoredCard["simulation"]>;
export interface ScopedSimulation {
  readonly scope: string;
  readonly requestId: string;
  readonly state: Simulation;
  readonly read?: () => string | null;
  readonly applyReminder?: () => Promise<{ readonly ok: boolean; readonly text: string }>;
  readonly reminderSelectionValid?: () => boolean;
  busy?: boolean;
}

export function resolveAssistantCard(cards: ReadonlyMap<string, ScopedSimulation>, scope: string, logger: AppLogger,
  id: string, decision: "confirm" | "cancel"): Simulation["status"] {
  const card = cards.get(id);
  if (!card) return "expired";
  if (card.applyReminder) return card.state.status;
  if (card.state.status !== "pending") return card.state.status;
  if (card.scope !== scope) card.state.status = "expired";
  else if (decision === "cancel") card.state.status = "cancelled";
  else if (!card.read) card.state.status = "confirmed";
  else {
    const result = card.read();
    if (result) card.state.result = result;
    card.state.status = result ? "confirmed" : "expired";
  }
  logger.info("assistant_tool_pilot", card.requestId, "mobile.assistant", {
    route: "simulation", reason_code: card.state.status,
  });
  return card.state.status;
}
