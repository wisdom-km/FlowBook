import { type ActorContext, type DomainError, type Result, ok } from "@flowbook/core";
import type { SqlExecutor } from "./sqlDriver";
import { many } from "./sqliteCatalog";
import type { MerchantOverride } from "./sqliteCatalog";
import { allowWorkspace } from "./sqliteLedgerReads";
import { text } from "./sqlRows";

export function listMerchantOverrides(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
): Result<readonly MerchantOverride[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const rows = many(db, "SELECT * FROM merchant_category_overrides WHERE workspace_id = ? ORDER BY rowid", workspaceId);
  return ok(rows.map((row) => ({
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    merchantKey: text(row, "merchant_key"),
    categoryId: text(row, "category_id"),
    updatedAt: text(row, "updated_at"),
  })));
}
