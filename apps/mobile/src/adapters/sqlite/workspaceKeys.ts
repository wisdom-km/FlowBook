import type { WorkspaceType } from "@flowbook/core";
import type { SqlExecutor } from "./sqlDriver";

export interface WorkspaceKey {
  readonly id: string;
  readonly type: WorkspaceType;
}

export function readWorkspaceKeys(db: SqlExecutor): readonly WorkspaceKey[] {
  const keys: WorkspaceKey[] = [];
  for (const row of db.getAllSync("SELECT id, type FROM workspaces ORDER BY rowid")) {
    if (typeof row !== "object" || row === null || !("id" in row) || !("type" in row)) {
      continue;
    }
    const id = row.id;
    const type = row.type;
    if (typeof id === "string" && (type === "personal" || type === "company")) {
      keys.push({ id, type });
    }
  }
  return keys;
}
