import { domainError, err, ok, type AccountActivityTotals, type ActorContext, type DomainError, type Result } from "@flowbook/core";
import { allowWorkspace } from "./sqliteLedgerReads";
import type { SqlExecutor } from "./sqlDriver";
import { integer, rowObject, text } from "./sqlRows";

export function readAccountActivityTotals(db: SqlExecutor, actor: ActorContext, workspaceId: string):
Result<readonly AccountActivityTotals[] | null, DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) return allowed;
  try {
    const rows = db.getAllSync(`SELECT a.id AS account_id,
        SUM(CASE WHEN l.direction='debit' THEN l.amount_minor ELSE 0 END) AS debit_minor,
        SUM(CASE WHEN l.direction='credit' THEN l.amount_minor ELSE 0 END) AS credit_minor,
        SUM(CASE WHEN l.direction='debit' THEN l.base_amount_minor ELSE 0 END) AS debit_base,
        SUM(CASE WHEN l.direction='credit' THEN l.base_amount_minor ELSE 0 END) AS credit_base,
        SUM(CASE WHEN l.id IS NOT NULL AND (e.workspace_id IS NULL OR e.workspace_id <> a.workspace_id) THEN 1 ELSE 0 END) AS inconsistent
      FROM accounts a
      LEFT JOIN journal_lines l ON l.account_id=a.id
      LEFT JOIN journal_entries e ON e.id=l.entry_id
      WHERE a.workspace_id=?
      GROUP BY a.id`, workspaceId).map(rowObject);
    if (rows.some(row => integer(row, "inconsistent") > 0)) {
      return err(domainError("workspace_forbidden", "资产记录中存在账本归属不一致的分录。"));
    }
    return ok(rows.map(row => ({
      accountId: text(row, "account_id"), debitMinor: integer(row, "debit_minor"),
      creditMinor: integer(row, "credit_minor"), debitBaseMinor: integer(row, "debit_base"),
      creditBaseMinor: integer(row, "credit_base"),
    })));
  } catch (error) {
    // Large directional sums can overflow independently of the original signed running balance.
    if (error instanceof Error && /integer overflow|不是安全整数/.test(error.message)) return ok(null);
    throw error;
  }
}
