export const SCHEMA_V3 = `
CREATE TABLE IF NOT EXISTS local_reminders (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  title TEXT NOT NULL,
  local_date TEXT NOT NULL,
  local_time TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  notify_at INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('planned','attempted','blocked','dismissed'))
);
CREATE INDEX IF NOT EXISTS reminders_workspace_date ON local_reminders(workspace_id, local_date, local_time);
`;
export const SCHEMA_V3_DOWN = "DROP TABLE IF EXISTS local_reminders;";
