import type { ReminderFields } from "@flowbook/core";
import type { SqlExecutor } from "./sqlDriver";
import { integer, rowObject, text } from "./sqlRows";

export interface LocalReminder extends ReminderFields {
  readonly id: string;
  readonly workspaceId: string;
  readonly state: "planned" | "attempted" | "blocked" | "dismissed";
  readonly revision: number;
}

function model(value: unknown): LocalReminder {
  const row = rowObject(value);
  const state = text(row, "state");
  if (state !== "planned" && state !== "attempted" && state !== "blocked" && state !== "dismissed") throw new Error("invalid_reminder_state");
  return {
    id: text(row, "id"), workspaceId: text(row, "workspace_id"), title: text(row, "title"),
    date: text(row, "local_date"), time: text(row, "local_time"), state, revision: integer(row, "revision"),
  };
}
export function queryReminders(db: SqlExecutor, workspaceId: string, month: string) {
  return db.getAllSync("SELECT * FROM local_reminders WHERE workspace_id=? AND local_date LIKE ? ORDER BY local_date, local_time",
    workspaceId, month + "-%").map(model);
}
export function findReminder(db: SqlExecutor, workspaceId: string, id: string) {
  const row = db.getFirstSync("SELECT * FROM local_reminders WHERE workspace_id=? AND id=?", workspaceId, id);
  return row ? model(row) : null;
}
export function saveLocalReminder(db: SqlExecutor, workspaceId: string, id: string, input: ReminderFields, at: number, previous: number | undefined) {
  if (previous !== undefined) {
    return db.runSync(`UPDATE local_reminders SET title=?,local_date=?,local_time=?,due_at=?,notify_at=?,revision=revision+1,state='planned'
      WHERE workspace_id=? AND id=? AND revision=?`, input.title, input.date, input.time, at, at, workspaceId, id, previous).changes === 1;
  }
  db.runSync("INSERT INTO local_reminders VALUES (?,?,?,?,?,?,?,1,'planned')", id, workspaceId, input.title, input.date, input.time, at, at);
  return true;
}
export function deleteLocalReminder(db: SqlExecutor, workspaceId: string, id: string, revision: number) {
  return db.runSync("DELETE FROM local_reminders WHERE workspace_id=? AND id=? AND revision=?", workspaceId, id, revision).changes === 1;
}
