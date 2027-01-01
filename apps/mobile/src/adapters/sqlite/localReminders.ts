import { isLocalReminderCategory, type LocalReminderCategory, type ReminderFields } from "@flowbook/core";
import type { SqlExecutor } from "./sqlDriver";
import { integer, rowObject, text } from "./sqlRows";

export interface LocalReminder extends ReminderFields {
  readonly id: string;
  readonly workspaceId: string;
  readonly state: "planned" | "attempted" | "blocked" | "dismissed";
  readonly revision: number;
  readonly category: LocalReminderCategory;
}

function model(value: unknown): LocalReminder {
  const row = rowObject(value);
  const state = text(row, "state");
  if (state !== "planned" && state !== "attempted" && state !== "blocked" && state !== "dismissed") throw new Error("invalid_reminder_state");
  const category = text(row, "category");
  if (!isLocalReminderCategory(category)) throw new Error("invalid_reminder_category");
  return {
    id: text(row, "id"), workspaceId: text(row, "workspace_id"), title: text(row, "title"),
    date: text(row, "local_date"), time: text(row, "local_time"), state, category, revision: integer(row, "revision"),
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
export function countReminderTargets(db: SqlExecutor, workspaceId: string, source: string, date?: string, time?: string): number {
  const row = db.getFirstSync(`SELECT COUNT(*) AS count FROM local_reminders
    WHERE workspace_id=? AND instr(?,title)>0 AND (? IS NULL OR local_date=?) AND (? IS NULL OR local_time=?)`,
    workspaceId, source, date ?? null, date ?? null, time ?? null, time ?? null);
  return integer(rowObject(row), "count");
}
export function saveLocalReminder(db: SqlExecutor, workspaceId: string, id: string,
  input: ReminderFields & { readonly category?: LocalReminderCategory }, at: number, previous: number | undefined,
  insertRevision = 1) {
  if (previous !== undefined) {
    return db.runSync(`UPDATE local_reminders SET title=?,local_date=?,local_time=?,due_at=?,notify_at=?,
      category=COALESCE(?,category),revision=revision+1,state='planned' WHERE workspace_id=? AND id=? AND revision=?`,
      input.title, input.date, input.time, at, at, input.category ?? null, workspaceId, id, previous).changes === 1;
  }
  db.runSync(`INSERT INTO local_reminders (id,workspace_id,title,local_date,local_time,due_at,notify_at,revision,state,category)
    VALUES (?,?,?,?,?,?,?,?,'planned',?)`, id, workspaceId, input.title, input.date, input.time, at, at, insertRevision, input.category ?? "reminder");
  return true;
}
export function deleteLocalReminder(db: SqlExecutor, workspaceId: string, id: string, revision: number) {
  return db.runSync("DELETE FROM local_reminders WHERE workspace_id=? AND id=? AND revision=?", workspaceId, id, revision).changes === 1;
}

export function snoozeLocalReminder(db: SqlExecutor, row: LocalReminder, notifyAt: number) {
  return db.runSync(`UPDATE local_reminders SET notify_at=?,revision=revision+1,state='planned'
    WHERE workspace_id=? AND id=? AND revision=? AND state='attempted'`,
  notifyAt, row.workspaceId, row.id, row.revision).changes === 1;
}

export function firstDueReminder(db: SqlExecutor, workspaceId: string, now: number) {
  const row = db.getFirstSync(`SELECT * FROM local_reminders WHERE workspace_id=? AND state!='dismissed'
    AND notify_at<=? ORDER BY notify_at,id LIMIT 1`, workspaceId, now);
  return row ? model(row) : null;
}

export function acknowledgeLocal(db: SqlExecutor, row: Pick<LocalReminder,"id"|"workspaceId"|"revision">, now: number) {
  return db.runSync(`UPDATE local_reminders SET state='dismissed',revision=revision+1
    WHERE workspace_id=? AND id=? AND revision=? AND state!='dismissed' AND notify_at<=?`,
    row.workspaceId, row.id, row.revision, now).changes === 1;
}
