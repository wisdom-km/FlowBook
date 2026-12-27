import {
  REASON,
  domainError,
  err,
  ok,
  type Account,
  type ActorContext,
  type CurrencyCode,
  type DomainError,
  type Result,
  type Workspace,
  type WorkspaceType,
} from "@flowbook/core";
import type { SqlExecutor, SqlValue } from "./sqlDriver";
import { allowWorkspace, mapAccount, mapWorkspace } from "./sqliteLedgerReads";
import { bit, integer, integerOrNull, rowObject, text, textOrNull, type SqlRow } from "./sqlRows";

export interface NewWorkspace {
  readonly id: string;
  readonly type: WorkspaceType;
  readonly name: string;
  readonly baseCurrency: CurrencyCode;
  readonly themeKey: string | null;
  readonly defaultAccountId: string | null;
  readonly createdAt: string;
  readonly archivedAt: string | null;
}

export interface AccountDraft extends Account {
  readonly subtype: string | null;
  readonly bankPresetCode: string | null;
  readonly cardLast4: string | null;
  readonly creditLimitMinor: number | null;
}

export interface CategoryRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly kind: "expense" | "income";
  readonly name: string;
  readonly iconKey: string | null;
  readonly archivedAt: string | null;
}

export interface NamedRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly archivedAt: string | null;
}

export interface TagRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
}

export interface FxRateRecord {
  readonly workspaceId: string;
  readonly baseCurrency: string;
  readonly quoteCurrency: string;
  readonly rateDate: string;
  readonly rateE6: number;
  readonly source: string;
}

export interface MerchantOverride {
  readonly id: string;
  readonly workspaceId: string;
  readonly merchantKey: string;
  readonly categoryId: string;
  readonly updatedAt: string;
}

export interface AuditLogRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly requestId: string;
  readonly event: string;
  readonly reasonCode: string | null;
  readonly createdAt: string;
}

export function inTx<T>(db: SqlExecutor, depth: number, work: () => T): T {
  if (depth !== 0) {
    return work();
  }
  return db.withTransactionSync(work);
}

export function one(db: SqlExecutor, source: string, ...params: SqlValue[]): SqlRow | undefined {
  const value = db.getFirstSync(source, ...params);
  if (value === null || value === undefined) {
    return undefined;
  }
  return rowObject(value);
}

export function many(db: SqlExecutor, source: string, ...params: SqlValue[]): SqlRow[] {
  return db.getAllSync(source, ...params).map((item) => rowObject(item));
}

const ID_WORKSPACE_SQL = {
  accounts: "SELECT workspace_id FROM accounts WHERE id = ?",
  categories: "SELECT workspace_id FROM categories WHERE id = ?",
  counterparties: "SELECT workspace_id FROM counterparties WHERE id = ?",
  projects: "SELECT workspace_id FROM projects WHERE id = ?",
  tags: "SELECT workspace_id FROM tags WHERE id = ?",
  recurring_rules: "SELECT workspace_id FROM recurring_rules WHERE id = ?",
} as const;

type IdTable = keyof typeof ID_WORKSPACE_SQL;

export function guardSameWorkspace(
  db: SqlExecutor,
  table: IdTable,
  id: string,
  workspaceId: string,
): Result<void, DomainError> {
  const row = one(db, ID_WORKSPACE_SQL[table], id);
  if (!row || text(row, "workspace_id") === workspaceId) {
    return ok(undefined);
  }
  return err(domainError(REASON.workspaceForbidden, "这条记录属于其他工作区，不能覆盖。"));
}

export function guardOwnedReference(
  db: SqlExecutor,
  table: "accounts" | "categories",
  id: string,
  workspaceId: string,
  missing: string,
): Result<void, DomainError> {
  const row = one(db, ID_WORKSPACE_SQL[table], id);
  if (!row) {
    return err(domainError(REASON.notFound, missing));
  }
  if (text(row, "workspace_id") !== workspaceId) {
    return err(domainError(REASON.workspaceForbidden, "引用的记录属于其他工作区。"));
  }
  return ok(undefined);
}

function guard(actor: ActorContext, id: string, type: WorkspaceType | null): Result<void, DomainError> {
  if (!actor.authorizedWorkspaceIds.includes(id)) {
    return err(domainError(REASON.workspaceForbidden, "当前身份无权写入该工作区。见 ARCHITECTURE.md 第 8 节。"));
  }
  if (actor.role === "accountant" && type === "personal") {
    return err(domainError(REASON.accountantPersonalForbidden, "会计角色严禁读取个人工作区。见 ARCHITECTURE.md 第 8 节。"));
  }
  return ok(undefined);
}

export function createWorkspace(db: SqlExecutor, depth: number, actor: ActorContext, input: NewWorkspace): Result<Workspace, DomainError> {
  const allowed = guard(actor, input.id, input.type);
  if (!allowed.ok) {
    return allowed;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO workspaces (id, type, name, base_currency, theme_key, default_account_id, created_at, archived_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      input.id,
      input.type,
      input.name,
      input.baseCurrency,
      input.themeKey,
      input.defaultAccountId,
      input.createdAt,
      input.archivedAt,
    );
  });
  return allowWorkspace(db, actor, input.id);
}

export function listWorkspaces(db: SqlExecutor, actor: ActorContext): Result<readonly Workspace[], DomainError> {
  const rows = many(db, "SELECT * FROM workspaces ORDER BY rowid").map(mapWorkspace);
  const visible: Workspace[] = [];
  for (const workspace of rows) {
    const allowed = allowWorkspace(db, actor, workspace.id);
    if (allowed.ok) {
      visible.push(allowed.value);
    }
  }
  return ok(visible);
}

export function createAccount(db: SqlExecutor, depth: number, actor: ActorContext, input: AccountDraft): Result<Account, DomainError> {
  const allowed = allowWorkspace(db, actor, input.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO accounts (
        id, workspace_id, group_kind, subtype, bank_preset_code, name, card_last4, currency, include_in_net_worth,
        opening_balance_minor, opening_rate_e6, credit_limit_minor, billing_day, due_day, archived_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.id,
      input.workspaceId,
      input.groupKind,
      input.subtype,
      input.bankPresetCode,
      input.name,
      input.cardLast4,
      input.currency,
      bit(input.includeInNetWorth),
      input.openingBalanceMinor,
      input.openingRateE6,
      input.creditLimitMinor,
      input.billingDay,
      input.dueDay,
      input.archivedAt,
    );
  });
  const row = one(db, "SELECT * FROM accounts WHERE id = ?", input.id);
  if (!row) {
    return err(domainError(REASON.notFound, "账户没有写入。"));
  }
  return ok(mapAccount(row));
}

export function readAccountProfile(db: SqlExecutor, actor: ActorContext, accountId: string): Result<AccountDraft, DomainError> {
  const row = one(db, "SELECT * FROM accounts WHERE id = ?", accountId);
  if (!row) {
    return err(domainError(REASON.notFound, "账户不存在。"));
  }
  const account = mapAccount(row);
  const allowed = allowWorkspace(db, actor, account.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(mapAccountProfile(row));
}

function mapAccountProfile(row: SqlRow): AccountDraft {
  return {
    ...mapAccount(row),
    subtype: textOrNull(row, "subtype"),
    bankPresetCode: textOrNull(row, "bank_preset_code"),
    cardLast4: textOrNull(row, "card_last4"),
    creditLimitMinor: integerOrNull(row, "credit_limit_minor"),
  };
}

export function readAccountProfiles(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly AccountDraft[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) return allowed;
  return ok(db.getAllSync("SELECT * FROM accounts WHERE workspace_id = ? ORDER BY rowid", workspaceId)
    .map(row => mapAccountProfile(rowObject(row))));
}

function mapCategory(row: SqlRow): CategoryRecord {
  const kind = text(row, "kind");
  if (kind !== "expense" && kind !== "income") {
    throw new Error("分类方向无效。");
  }
  return {
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    kind,
    name: text(row, "name"),
    iconKey: textOrNull(row, "icon_key"),
    archivedAt: textOrNull(row, "archived_at"),
  };
}

export function saveCategory(db: SqlExecutor, depth: number, actor: ActorContext, input: CategoryRecord): Result<CategoryRecord, DomainError> {
  const allowed = allowWorkspace(db, actor, input.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const owned = guardSameWorkspace(db, "categories", input.id, input.workspaceId);
  if (!owned.ok) {
    return owned;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO categories (id, workspace_id, kind, name, icon_key, archived_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind,
         name = excluded.name,
         icon_key = excluded.icon_key,
         archived_at = excluded.archived_at`,
      input.id,
      input.workspaceId,
      input.kind,
      input.name,
      input.iconKey,
      input.archivedAt,
    );
  });
  return ok(input);
}

export function listCategories(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly CategoryRecord[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(many(db, "SELECT * FROM categories WHERE workspace_id = ? ORDER BY rowid", workspaceId).map(mapCategory));
}

function mapFxRate(row: SqlRow): FxRateRecord {
  return {
    workspaceId: text(row, "workspace_id"),
    baseCurrency: text(row, "base_currency"),
    quoteCurrency: text(row, "quote_currency"),
    rateDate: text(row, "rate_date"),
    rateE6: integer(row, "rate_e6"),
    source: text(row, "source"),
  };
}

export function findLatestFxRate(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
  baseCurrency: string,
  quoteCurrency: string,
): Result<FxRateRecord | null, DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const row = one(
    db,
    `SELECT * FROM fx_rates_cache
     WHERE workspace_id = ? AND base_currency = ? AND quote_currency = ? AND source != 'fallback'
     ORDER BY rate_date DESC
     LIMIT 1`,
    workspaceId,
    baseCurrency,
    quoteCurrency,
  );
  return ok(row ? mapFxRate(row) : null);
}
