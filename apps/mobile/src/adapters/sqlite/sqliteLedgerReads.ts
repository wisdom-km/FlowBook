import {
  authorizeWorkspace,
  REASON,
  domainError,
  err,
  ok,
  type Account,
  type ActorContext,
  type ApprovalStatus,
  type CategoryKind,
  type CurrencyCode,
  type Direction,
  type DomainError,
  type EntryKind,
  type GroupKind,
  type JournalEntry,
  type JournalLine,
  type Result,
  type SettlementLink,
  type Workspace,
  type WorkspaceType,
} from "@flowbook/core";
import type { SqlExecutor } from "./sqlDriver";
import { flag, integer, integerOrNull, rowObject, text, textOrNull, type SqlRow } from "./sqlRows";

const CURRENCIES = ["CNY", "HKD", "USD", "EUR", "GBP", "SGD", "JPY"] as const;

function oneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  for (const item of allowed) {
    if (item === value) {
      return item;
    }
  }
  throw new Error(`${label} 无效。`);
}

function currencyOf(value: string): CurrencyCode {
  return oneOf(value, CURRENCIES, "币种");
}

export function mapWorkspace(row: SqlRow): Workspace {
  return {
    id: text(row, "id"),
    type: oneOf<WorkspaceType>(text(row, "type"), ["personal", "company"], "工作区类型"),
    name: text(row, "name"),
    baseCurrency: currencyOf(text(row, "base_currency")),
    archivedAt: textOrNull(row, "archived_at"),
  };
}

export function mapAccount(row: SqlRow): Account {
  return {
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    groupKind: oneOf<GroupKind>(text(row, "group_kind"), ["liquid", "valuation", "receivable", "liability"], "账户分组"),
    name: text(row, "name"),
    currency: currencyOf(text(row, "currency")),
    includeInNetWorth: flag(row, "include_in_net_worth"),
    openingBalanceMinor: integer(row, "opening_balance_minor"),
    openingRateE6: integer(row, "opening_rate_e6"),
    billingDay: integerOrNull(row, "billing_day"),
    dueDay: integerOrNull(row, "due_day"),
    archivedAt: textOrNull(row, "archived_at"),
  };
}

export function mapEntry(row: SqlRow): JournalEntry {
  return {
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    entryKind: oneOf<EntryKind>(
      text(row, "entry_kind"),
      ["standard", "transfer", "refund", "reconcile", "lending", "borrowing", "reimbursement_link", "void"],
      "分录类型",
    ),
    approvalStatus: oneOf<ApprovalStatus>(
      text(row, "approval_status"),
      ["draft", "pending", "approved", "rejected", "posted", "voided"],
      "审批状态",
    ),
    txDate: text(row, "tx_date"),
    accrualPeriod: text(row, "accrual_period"),
    description: text(row, "description"),
    categoryId: textOrNull(row, "category_id"),
    categoryKind: optionalKind(textOrNull(row, "category_kind")),
    source: textOrNull(row, "source"),
    importFingerprint: textOrNull(row, "import_fingerprint"),
    linkedEntryId: textOrNull(row, "linked_entry_id"),
    parentEntryId: textOrNull(row, "parent_entry_id"),
    lockedAt: textOrNull(row, "locked_at"),
    createdBy: text(row, "created_by"),
    approvedBy: textOrNull(row, "approved_by"),
  };
}

function optionalKind(value: string | null): CategoryKind | null {
  if (value === null) {
    return null;
  }
  return oneOf<CategoryKind>(value, ["expense", "income"], "分类方向");
}

export function mapLine(row: SqlRow): JournalLine {
  return {
    id: text(row, "id"),
    entryId: text(row, "entry_id"),
    accountId: text(row, "account_id"),
    direction: oneOf<Direction>(text(row, "direction"), ["debit", "credit"], "借贷方向"),
    amountMinor: integer(row, "amount_minor"),
    currency: currencyOf(text(row, "currency")),
    exchangeRateE6: integer(row, "exchange_rate_e6"),
    baseAmountMinor: integer(row, "base_amount_minor"),
    taxRateBps: integerOrNull(row, "tax_rate_bps"),
    taxAmountMinor: integerOrNull(row, "tax_amount_minor"),
  };
}

export function mapSettlement(row: SqlRow): SettlementLink {
  return {
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    fromEntryId: text(row, "from_entry_id"),
    toEntryId: text(row, "to_entry_id"),
    amountMinor: integer(row, "amount_minor"),
  };
}

function firstRow(db: SqlExecutor, source: string, ...params: Array<string | number | null>): SqlRow | undefined {
  const value = db.getFirstSync(source, ...params);
  if (value === null || value === undefined) {
    return undefined;
  }
  return rowObject(value);
}

function allRows(db: SqlExecutor, source: string, ...params: Array<string | number | null>): SqlRow[] {
  return db.getAllSync(source, ...params).map((item) => rowObject(item));
}

export function allowWorkspace(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
): Result<Workspace, DomainError> {
  const row = firstRow(db, "SELECT * FROM workspaces WHERE id = ?", workspaceId);
  return authorizeWorkspace(actor, row ? mapWorkspace(row) : undefined, workspaceId);
}

export function readAccount(db: SqlExecutor, actor: ActorContext, accountId: string): Result<Account, DomainError> {
  const row = firstRow(db, "SELECT * FROM accounts WHERE id = ?", accountId);
  if (!row) {
    return err(domainError(REASON.notFound, "账户不存在。"));
  }
  const account = mapAccount(row);
  const allowed = allowWorkspace(db, actor, account.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(account);
}

export function readAccounts(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly Account[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(allRows(db, "SELECT * FROM accounts WHERE workspace_id = ? ORDER BY rowid", workspaceId).map(mapAccount));
}

export function readEntries(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly JournalEntry[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(allRows(db, "SELECT * FROM journal_entries WHERE workspace_id = ? ORDER BY rowid", workspaceId).map(mapEntry));
}

export function readEntryLines(db: SqlExecutor, actor: ActorContext, entryId: string): Result<readonly JournalLine[], DomainError> {
  const row = firstRow(db, "SELECT * FROM journal_entries WHERE id = ?", entryId);
  if (!row) {
    return err(domainError(REASON.notFound, "分录不存在。"));
  }
  const entry = mapEntry(row);
  const allowed = allowWorkspace(db, actor, entry.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(allRows(db, "SELECT * FROM journal_lines WHERE entry_id = ? ORDER BY rowid", entryId).map(mapLine));
}

export function readAccountLines(db: SqlExecutor, actor: ActorContext, accountId: string): Result<readonly JournalLine[], DomainError> {
  const account = readAccount(db, actor, accountId);
  if (!account.ok) {
    return account;
  }
  return ok(allRows(db, "SELECT * FROM journal_lines WHERE account_id = ? ORDER BY rowid", accountId).map(mapLine));
}

export function readSettlements(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
): Result<readonly SettlementLink[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(
    allRows(db, "SELECT * FROM settlement_links WHERE workspace_id = ? ORDER BY rowid", workspaceId).map(mapSettlement),
  );
}

export function readPeriodLocked(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
  accrualPeriod: string,
): Result<boolean, DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const row = firstRow(
    db,
    "SELECT 1 AS locked FROM period_locks WHERE workspace_id = ? AND accrual_period = ?",
    workspaceId,
    accrualPeriod,
  );
  return ok(row !== undefined);
}
