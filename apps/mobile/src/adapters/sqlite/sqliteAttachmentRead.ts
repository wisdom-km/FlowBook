import { ok, type ActorContext, type DomainError, type Result } from "@flowbook/core";
import type { SqlExecutor } from "./sqlDriver";
import { allowWorkspace } from "./sqliteLedgerReads";
import { rowObject, text } from "./sqlRows";

export function listAttachmentEntryIds(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
): Result<readonly string[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const rows = db.getAllSync("SELECT DISTINCT entry_id FROM attachments WHERE workspace_id = ?", workspaceId);
  return ok(rows.map((item) => text(rowObject(item), "entry_id")));
}
