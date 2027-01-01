import { expect, it } from "vitest";
import { evaluationActionMatchesCard } from "./assistantEvaluationAction";

it("authorizes selecting and confirming only the expected action on a matching card", () => {
  const cancel = { toolKind: "reminder", reminderAction: "cancel", simulation: "pending" } as const;
  const copy = { ...cancel, reminderAction: "copy" } as const;
  expect(evaluationActionMatchesCard("reminder.undo", "reminder.cancel", cancel)).toBe(false);
  expect(evaluationActionMatchesCard("reminder.copy", "reminder.copy", cancel)).toBe(false);
  expect(evaluationActionMatchesCard("reminder.copy", "reminder.copy", copy)).toBe(true);
  expect(evaluationActionMatchesCard("reminder.copy", undefined, copy)).toBe(false);
  expect(evaluationActionMatchesCard("reminder.copy", "reminder.copy", { ...copy, simulation: "confirmed" })).toBe(false);
});
