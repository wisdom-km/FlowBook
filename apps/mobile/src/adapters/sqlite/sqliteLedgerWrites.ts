import type { Account, JournalEntry, JournalLine, PeriodLock, SettlementLink } from "@flowbook/core";
import type { SqlExecutor, SqlValue } from "./sqlDriver";
import { bit } from "./sqlRows";

function requireWrite(depth: number): void {
  if (depth === 0) {
    throw new Error("账本写入必须放在 runInTransaction 里。见 ARCHITECTURE.md 第 8 节。");
  }
}

function exists(db: SqlExecutor, source: string, id: string): boolean {
  const row = db.getFirstSync(source, id);
  return row !== null && row !== undefined;
}

export function insertEntry(db: SqlExecutor, depth: number, entry: JournalEntry): void {
  requireWrite(depth);
  if (exists(db, "SELECT id FROM journal_entries WHERE id = ?", entry.id)) {
    throw new Error("分录 id 重复。");
  }
  const stamp = `${entry.txDate}T00:00:00.000Z`;
  run(db, `INSERT INTO journal_entries (
    id, workspace_id, entry_kind, tx_date, accrual_period, description, category_id, category_kind,
    counterparty_id, project_id, source, import_fingerprint, linked_entry_id, parent_entry_id,
    approval_status, created_by, approved_by, locked_at, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
    entry.id,
    entry.workspaceId,
    entry.entryKind,
    entry.txDate,
    entry.accrualPeriod,
    entry.description,
    entry.categoryId,
    entry.categoryKind,
    entry.source,
    entry.importFingerprint,
    entry.linkedEntryId,
    entry.parentEntryId,
    entry.approvalStatus,
    entry.createdBy,
    entry.approvedBy,
    entry.lockedAt,
    stamp,
    stamp,
  ]);
}

export function insertLine(db: SqlExecutor, depth: number, line: JournalLine): void {
  requireWrite(depth);
  if (exists(db, "SELECT id FROM journal_lines WHERE id = ?", line.id)) {
    throw new Error("分录行 id 重复。");
  }
  run(db, `INSERT INTO journal_lines (
    id, entry_id, account_id, direction, amount_minor, currency, exchange_rate_e6, base_amount_minor, tax_rate_bps, tax_amount_minor
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
    line.id,
    line.entryId,
    line.accountId,
    line.direction,
    line.amountMinor,
    line.currency,
    line.exchangeRateE6,
    line.baseAmountMinor,
    line.taxRateBps,
    line.taxAmountMinor,
  ]);
}

export function insertSettlement(db: SqlExecutor, depth: number, link: SettlementLink): void {
  requireWrite(depth);
  if (exists(db, "SELECT id FROM settlement_links WHERE id = ?", link.id)) {
    throw new Error("核销 id 重复。");
  }
  run(db, `INSERT INTO settlement_links (id, workspace_id, from_entry_id, to_entry_id, amount_minor) VALUES (?, ?, ?, ?, ?)`, [
    link.id,
    link.workspaceId,
    link.fromEntryId,
    link.toEntryId,
    link.amountMinor,
  ]);
}

export function updateEntry(db: SqlExecutor, depth: number, entry: JournalEntry): void {
  requireWrite(depth);
  const result = run(db, `UPDATE journal_entries SET
    workspace_id = ?, entry_kind = ?, tx_date = ?, accrual_period = ?, description = ?, category_id = ?, category_kind = ?,
    source = ?, import_fingerprint = ?, linked_entry_id = ?, parent_entry_id = ?, approval_status = ?, created_by = ?,
    approved_by = ?, locked_at = ?, updated_at = ?
    WHERE id = ? AND workspace_id = ?`, [
    entry.workspaceId,
    entry.entryKind,
    entry.txDate,
    entry.accrualPeriod,
    entry.description,
    entry.categoryId,
    entry.categoryKind,
    entry.source,
    entry.importFingerprint,
    entry.linkedEntryId,
    entry.parentEntryId,
    entry.approvalStatus,
    entry.createdBy,
    entry.approvedBy,
    entry.lockedAt,
    entry.lockedAt ?? `${entry.txDate}T00:00:00.000Z`,
    entry.id,
    entry.workspaceId,
  ]);
  if (result.changes === 0) {
    throw new Error("要更新的分录不存在。");
  }
}

export function updateAccount(db: SqlExecutor, depth: number, account: Account): void {
  requireWrite(depth);
  const result = run(db, `UPDATE accounts SET
    workspace_id = ?, group_kind = ?, name = ?, currency = ?, include_in_net_worth = ?, opening_balance_minor = ?,
    opening_rate_e6 = ?, billing_day = ?, due_day = ?, archived_at = ?
    WHERE id = ? AND workspace_id = ?`, [
    account.workspaceId,
    account.groupKind,
    account.name,
    account.currency,
    bit(account.includeInNetWorth),
    account.openingBalanceMinor,
    account.openingRateE6,
    account.billingDay,
    account.dueDay,
    account.archivedAt,
    account.id,
    account.workspaceId,
  ]);
  if (result.changes === 0) {
    throw new Error("要更新的账户不存在。");
  }
}

export function lockPeriod(db: SqlExecutor, depth: number, lock: PeriodLock): void {
  requireWrite(depth);
  run(db, `INSERT INTO period_locks (workspace_id, accrual_period, locked_at) VALUES (?, ?, ?)`, [
    lock.workspaceId,
    lock.accrualPeriod,
    lock.lockedAt,
  ]);
  run(
    db,
    `UPDATE journal_entries SET locked_at = COALESCE(locked_at, ?), updated_at = ? WHERE workspace_id = ? AND accrual_period = ?`,
    [lock.lockedAt, lock.lockedAt, lock.workspaceId, lock.accrualPeriod],
  );
}

function run(db: SqlExecutor, source: string, params: readonly SqlValue[]) {
  return db.runSync(source, ...params);
}
