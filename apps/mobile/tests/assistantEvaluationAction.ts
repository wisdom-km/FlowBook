import type { ChatCardModel } from "../src/ui/model/core5Models";

export const evaluationActions = [
  "ledger.post", "finance.read", "account.lookup", "ledger.simulate", "reminder.create", "reminder.list",
  "reminder.reschedule", "reminder.copy", "reminder.cancel", "reminder.undo", "reminder.snooze",
] as const;

export type EvaluationAction = typeof evaluationActions[number];

export function evaluationActionMatchesCard(expected: EvaluationAction | undefined, actual: string | undefined,
  card: Pick<ChatCardModel, "toolKind" | "reminderAction" | "simulation">): boolean {
  if (!expected) return true;
  if (expected !== actual) return false;
  if (expected === "reminder.list") {
    return card.toolKind === "reminder" && card.reminderAction === undefined && card.simulation === "confirmed";
  }
  if (card.simulation !== "pending") return false;
  if (expected === "account.lookup") return card.toolKind === "account";
  if (expected === "ledger.simulate") return card.toolKind === undefined;
  return card.toolKind === "reminder" && expected === `reminder.${card.reminderAction}`;
}
