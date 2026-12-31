import { readFileSync } from "node:fs";
import { evaluationActions, type EvaluationAction } from "./assistantEvaluationAction";

interface SyntheticCase {
  readonly id: string;
  readonly turns: readonly EvaluationTurn[];
}
const kinds = ["posting", "finance", "account", "simulation", "reminder", "none"] as const;
type Kind = typeof kinds[number];
interface EvaluationTurn {
  readonly text: string;
  readonly decision?: "confirm" | "cancel";
  readonly selectReminder?: true;
  readonly simulateAlarmFired?: true;
  readonly expected: {
    readonly kind: Kind;
    readonly entriesAdded?: 0 | 1;
    readonly posting?: { readonly amountMinor: number; readonly direction: "income" | "expense"; readonly date: string;
      readonly status?: "posted" | "voided"; readonly replayed?: boolean };
    readonly financeIncludes?: readonly string[];
    readonly manualFinancialReminder?: boolean;
    readonly action?: EvaluationAction;
    readonly request?: "model" | "local";
    readonly reminderResult?: string;
    readonly amountMinor?: number;
    readonly status?: "pending" | "confirmed" | "cancelled" | "expired";
    readonly outcome?: string;
    readonly modelDecision?: string;
    readonly accountName?: string;
    readonly currency?: string;
    readonly reminder?: {
      readonly month: string;
      readonly count: number;
      readonly date?: string;
      readonly time?: string;
      readonly sameIdAsPrevious?: boolean;
      readonly schedules?: number;
      readonly revision?: number;
      readonly targetDate?: string;
      readonly titleIncludes?: readonly string[];
    };
  };
}

export function tokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function validTurn(value: unknown): value is EvaluationTurn {
  if (typeof value !== "object" || value === null) return false;
  const turn = value as Partial<EvaluationTurn>;
  const expected = turn.expected;
  const reminder = expected?.reminder;
  return typeof turn.text === "string" && turn.text.trim().length > 0 && turn.text.length <= 1000 &&
    (turn.decision === undefined || turn.decision === "confirm" || turn.decision === "cancel") &&
    (turn.selectReminder === undefined || turn.selectReminder === true) &&
    (turn.simulateAlarmFired === undefined || turn.simulateAlarmFired === true) &&
    !!expected && kinds.includes(expected.kind) &&
    (expected.entriesAdded === undefined || expected.entriesAdded === 0 || expected.entriesAdded === 1) &&
    (expected.posting === undefined || (expected.kind === "posting" && Number.isSafeInteger(expected.posting.amountMinor) &&
      expected.posting.amountMinor > 0 && (expected.posting.direction === "income" || expected.posting.direction === "expense") &&
      /^\d{4}-\d{2}-\d{2}$/.test(expected.posting.date) &&
      (expected.posting.status === undefined || expected.posting.status === "posted" || expected.posting.status === "voided") &&
      (expected.posting.replayed === undefined || typeof expected.posting.replayed === "boolean"))) &&
    (expected.financeIncludes === undefined || (expected.kind === "finance" && Array.isArray(expected.financeIncludes) &&
      expected.financeIncludes.length > 0 && expected.financeIncludes.length <= 20 &&
      expected.financeIncludes.every(item => typeof item === "string" && item.trim().length > 0 && item.length <= 160))) &&
    (expected.manualFinancialReminder === undefined || typeof expected.manualFinancialReminder === "boolean") &&
    (expected.action === undefined || evaluationActions.includes(expected.action)) &&
    (expected.request === undefined || expected.request === "model" || expected.request === "local") &&
    (expected.reminderResult === undefined || (expected.kind === "reminder" && typeof expected.reminderResult === "string" && expected.reminderResult.length <= 2500)) &&
    (expected.amountMinor === undefined || (expected.kind === "simulation" && tokenCount(expected.amountMinor) !== undefined && expected.amountMinor > 0)) &&
    (expected.status === undefined || ["pending", "confirmed", "cancelled", "expired"].includes(expected.status)) &&
    (expected.outcome === undefined || /^[a-z_]{1,30}$/.test(expected.outcome)) &&
    (expected.modelDecision === undefined || /^[a-z_.]{1,30}$/.test(expected.modelDecision)) &&
    (expected.accountName === undefined || (typeof expected.accountName === "string" && expected.accountName.length <= 80)) &&
    (expected.currency === undefined || /^[A-Z]{3}$/.test(expected.currency)) &&
    (reminder === undefined || (!!reminder && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(reminder.month) &&
      Number.isSafeInteger(reminder.count) && reminder.count >= 0 &&
      (reminder.date === undefined || /^\d{4}-\d{2}-\d{2}$/.test(reminder.date)) &&
      (reminder.titleIncludes === undefined || (Array.isArray(reminder.titleIncludes) &&
        reminder.titleIncludes.length > 0 && reminder.titleIncludes.length <= 8 &&
        reminder.titleIncludes.every(part => typeof part === "string" && part.trim().length > 0 && part.length <= 40))) &&
      (reminder.targetDate === undefined || /^\d{4}-\d{2}-\d{2}$/.test(reminder.targetDate)) &&
      (reminder.time === undefined || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reminder.time)) &&
      (reminder.sameIdAsPrevious === undefined || typeof reminder.sameIdAsPrevious === "boolean") &&
      (reminder.schedules === undefined || tokenCount(reminder.schedules) !== undefined) &&
      (reminder.revision === undefined || tokenCount(reminder.revision) !== undefined)));
}
export function safeCases(path: string): readonly SyntheticCase[] {
  const rows = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 120) throw new Error("invalid synthetic cases");
  const ids = new Set<string>();
  for (const row of rows) {
    if (typeof row?.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(row.id) || ids.has(row.id) ||
        !Array.isArray(row.turns) || !row.turns.length || row.turns.length > 10 || !row.turns.every(validTurn)) {
      throw new Error("invalid synthetic case");
    }
    ids.add(row.id);
  }
  return rows;
}
