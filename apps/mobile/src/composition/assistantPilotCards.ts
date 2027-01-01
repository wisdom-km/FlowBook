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

export function bindReminderResolution(cards: Map<string, ScopedSimulation>, scope: () => string, logger: AppLogger) {
  return async function resolveReminder(id: string, decision: "select" | "confirm" | "cancel"): Promise<ScopedSimulation["state"]["status"]> {
    const card = cards.get(id);
    if (!card?.applyReminder) return "expired";
    if (card.busy || card.state.status !== "pending") return card.state.status;
    if (card.scope !== scope()) card.state.status = "expired";
    else if (decision === "cancel") card.state.status = "cancelled";
    else if (decision === "select") {
      if (!card.reminderSelectionValid?.()) card.state.status = "expired";
      else delete card.state.reminderCandidate;
    }
    else if (card.state.reminderCandidate) return "pending";
    else {
      card.busy = true;
      try {
        const result = await card.applyReminder();
        card.state.result = result.text;
        card.state.status = result.ok ? "confirmed" : "expired";
      } catch {
        card.state.status = "expired";
      } finally {
        card.busy = false;
      }
    }
    logger.info("assistant_tool_pilot", card.requestId, "mobile.assistant", {
      route: "reminder", reason_code: card.state.status,
    });
    return card.state.status;
  };
}
