import {
  REASON,
  domainError,
  err,
  ok,
  type ActorContext,
  type BillingCycle,
  type DomainError,
  type RecurringMode,
  type RecurringRule,
  type Result,
  type RuleKind,
  type RuleStatus,
} from "@flowbook/core";
import type { SqlExecutor } from "./sqlDriver";
import { currencyOf, oneOf } from "./sqlEnums";
import { allowWorkspace } from "./sqliteLedgerReads";
import {
  guardOwnedReference,
  guardSameWorkspace,
  inTx,
  many,
  one,
  type AuditLogRecord,
  type FxRateRecord,
  type MerchantOverride,
  type NamedRecord,
  type TagRecord,
} from "./sqliteCatalog";
import { bit, flag, integer, integerOrNull, text, textOrNull, type SqlRow } from "./sqlRows";

function saveNamed(
  db: SqlExecutor,
  depth: number,
  actor: ActorContext,
  table: "counterparties" | "projects",
  input: NamedRecord,
): Result<NamedRecord, DomainError> {
  const allowed = allowWorkspace(db, actor, input.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const owned = guardSameWorkspace(db, table, input.id, input.workspaceId);
  if (!owned.ok) {
    return owned;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO ${table} (id, workspace_id, name, archived_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, archived_at = excluded.archived_at`,
      input.id,
      input.workspaceId,
      input.name,
      input.archivedAt,
    );
  });
  return ok(input);
}

function listNamed(
  db: SqlExecutor,
  actor: ActorContext,
  table: "counterparties" | "projects",
  workspaceId: string,
): Result<readonly NamedRecord[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(
    many(db, `SELECT * FROM ${table} WHERE workspace_id = ? ORDER BY rowid`, workspaceId).map((row) => ({
      id: text(row, "id"),
      workspaceId: text(row, "workspace_id"),
      name: text(row, "name"),
      archivedAt: textOrNull(row, "archived_at"),
    })),
  );
}

export function saveCounterparty(db: SqlExecutor, depth: number, actor: ActorContext, input: NamedRecord): Result<NamedRecord, DomainError> {
  return saveNamed(db, depth, actor, "counterparties", input);
}

export function listCounterparties(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly NamedRecord[], DomainError> {
  return listNamed(db, actor, "counterparties", workspaceId);
}

export function saveProject(db: SqlExecutor, depth: number, actor: ActorContext, input: NamedRecord): Result<NamedRecord, DomainError> {
  return saveNamed(db, depth, actor, "projects", input);
}

export function listProjects(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly NamedRecord[], DomainError> {
  return listNamed(db, actor, "projects", workspaceId);
}

export function saveTag(db: SqlExecutor, depth: number, actor: ActorContext, input: TagRecord): Result<TagRecord, DomainError> {
  const allowed = allowWorkspace(db, actor, input.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const owned = guardSameWorkspace(db, "tags", input.id, input.workspaceId);
  if (!owned.ok) {
    return owned;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO tags (id, workspace_id, name) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
      input.id,
      input.workspaceId,
      input.name,
    );
  });
  return ok(input);
}

export function listTags(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly TagRecord[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(
    many(db, "SELECT * FROM tags WHERE workspace_id = ? ORDER BY rowid", workspaceId).map((row) => ({
      id: text(row, "id"),
      workspaceId: text(row, "workspace_id"),
      name: text(row, "name"),
    })),
  );
}

const CYCLES = ["weekly", "monthly", "quarterly", "yearly", "custom_days"] as const;
const KINDS = ["subscription", "bill", "salary"] as const;
const MODES = ["auto_post", "floating_draft"] as const;
const STATUSES = ["active", "paused", "cancelled"] as const;

function mapRule(row: SqlRow): RecurringRule {
  return {
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    name: text(row, "name"),
    ruleKind: oneOf<RuleKind>(text(row, "rule_kind"), KINDS, "周期类型"),
    mode: oneOf<RecurringMode>(text(row, "mode"), MODES, "周期模式"),
    billingCycle: oneOf<BillingCycle>(text(row, "billing_cycle"), CYCLES, "账单周期"),
    intervalDays: integerOrNull(row, "interval_days"),
    accountId: text(row, "account_id"),
    currency: currencyOf(text(row, "currency")),
    amountMinor: integer(row, "amount_minor"),
    nextRunDate: text(row, "next_run_date"),
    autoRenew: flag(row, "auto_renew"),
    trialEndDate: textOrNull(row, "trial_end_date"),
    toCancel: flag(row, "to_cancel"),
    remindDaysBefore: integer(row, "remind_days_before"),
    status: oneOf<RuleStatus>(text(row, "status"), STATUSES, "周期状态"),
    lastActualAmountMinor: integerOrNull(row, "last_actual_amount_minor"),
  };
}

export function saveRecurringRule(db: SqlExecutor, depth: number, actor: ActorContext, rule: RecurringRule): Result<RecurringRule, DomainError> {
  const allowed = allowWorkspace(db, actor, rule.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const account = guardOwnedReference(db, "accounts", rule.accountId, rule.workspaceId, "账户不存在。");
  if (!account.ok) {
    return account;
  }
  const owned = guardSameWorkspace(db, "recurring_rules", rule.id, rule.workspaceId);
  if (!owned.ok) {
    return owned;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO recurring_rules (
        id, workspace_id, rule_kind, mode, name, account_id, currency, amount_minor, billing_cycle, interval_days,
        next_run_date, auto_renew, trial_end_date, to_cancel, remind_days_before, active, status, last_actual_amount_minor
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        rule_kind = excluded.rule_kind,
        mode = excluded.mode,
        name = excluded.name,
        account_id = excluded.account_id,
        currency = excluded.currency,
        amount_minor = excluded.amount_minor,
        billing_cycle = excluded.billing_cycle,
        interval_days = excluded.interval_days,
        next_run_date = excluded.next_run_date,
        auto_renew = excluded.auto_renew,
        trial_end_date = excluded.trial_end_date,
        to_cancel = excluded.to_cancel,
        remind_days_before = excluded.remind_days_before,
        active = excluded.active,
        status = excluded.status,
        last_actual_amount_minor = excluded.last_actual_amount_minor`,
      rule.id,
      rule.workspaceId,
      rule.ruleKind,
      rule.mode,
      rule.name,
      rule.accountId,
      rule.currency,
      rule.amountMinor,
      rule.billingCycle,
      rule.intervalDays,
      rule.nextRunDate,
      bit(rule.autoRenew),
      rule.trialEndDate,
      bit(rule.toCancel),
      rule.remindDaysBefore,
      bit(rule.status === "active"),
      rule.status,
      rule.lastActualAmountMinor,
    );
  });
  return ok(rule);
}

export function listRecurringRules(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly RecurringRule[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(many(db, "SELECT * FROM recurring_rules WHERE workspace_id = ? ORDER BY rowid", workspaceId).map(mapRule));
}

export function saveFxRate(db: SqlExecutor, depth: number, actor: ActorContext, rate: FxRateRecord): Result<FxRateRecord, DomainError> {
  const allowed = allowWorkspace(db, actor, rate.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO fx_rates_cache (workspace_id, base_currency, quote_currency, rate_date, rate_e6, source)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, base_currency, quote_currency, rate_date)
       DO UPDATE SET rate_e6 = excluded.rate_e6, source = excluded.source`,
      rate.workspaceId,
      rate.baseCurrency,
      rate.quoteCurrency,
      rate.rateDate,
      rate.rateE6,
      rate.source,
    );
  });
  return ok(rate);
}

export function findFxRate(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
  baseCurrency: string,
  quoteCurrency: string,
  rateDate: string,
): Result<FxRateRecord | null, DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const row = one(
    db,
    `SELECT * FROM fx_rates_cache WHERE workspace_id = ? AND base_currency = ? AND quote_currency = ? AND rate_date = ?`,
    workspaceId,
    baseCurrency,
    quoteCurrency,
    rateDate,
  );
  if (!row) {
    return ok(null);
  }
  return ok({
    workspaceId: text(row, "workspace_id"),
    baseCurrency: text(row, "base_currency"),
    quoteCurrency: text(row, "quote_currency"),
    rateDate: text(row, "rate_date"),
    rateE6: integer(row, "rate_e6"),
    source: text(row, "source"),
  });
}

export function saveMerchantOverride(
  db: SqlExecutor,
  depth: number,
  actor: ActorContext,
  input: MerchantOverride,
): Result<MerchantOverride, DomainError> {
  const allowed = allowWorkspace(db, actor, input.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const category = guardOwnedReference(db, "categories", input.categoryId, input.workspaceId, "分类不存在。");
  if (!category.ok) {
    return category;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO merchant_category_overrides (id, workspace_id, merchant_key, category_id, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, merchant_key)
       DO UPDATE SET category_id = excluded.category_id, updated_at = excluded.updated_at`,
      input.id,
      input.workspaceId,
      input.merchantKey,
      input.categoryId,
      input.updatedAt,
    );
  });
  const row = one(
    db,
    "SELECT * FROM merchant_category_overrides WHERE workspace_id = ? AND merchant_key = ?",
    input.workspaceId,
    input.merchantKey,
  );
  if (!row) {
    return err(domainError(REASON.notFound, "商户分类记忆没有写入。"));
  }
  return ok({
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    merchantKey: text(row, "merchant_key"),
    categoryId: text(row, "category_id"),
    updatedAt: text(row, "updated_at"),
  });
}

export function findMerchantOverride(
  db: SqlExecutor,
  actor: ActorContext,
  workspaceId: string,
  merchantKey: string,
): Result<MerchantOverride | null, DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  const row = one(
    db,
    "SELECT * FROM merchant_category_overrides WHERE workspace_id = ? AND merchant_key = ?",
    workspaceId,
    merchantKey,
  );
  if (!row) {
    return ok(null);
  }
  return ok({
    id: text(row, "id"),
    workspaceId: text(row, "workspace_id"),
    merchantKey: text(row, "merchant_key"),
    categoryId: text(row, "category_id"),
    updatedAt: text(row, "updated_at"),
  });
}

export function appendAuditLog(db: SqlExecutor, depth: number, actor: ActorContext, input: AuditLogRecord): Result<AuditLogRecord, DomainError> {
  const allowed = allowWorkspace(db, actor, input.workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  inTx(db, depth, () => {
    db.runSync(
      `INSERT INTO audit_logs (id, workspace_id, request_id, event, reason_code, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      input.id,
      input.workspaceId,
      input.requestId,
      input.event,
      input.reasonCode,
      input.createdAt,
    );
  });
  return ok(input);
}

export function listAuditLogs(db: SqlExecutor, actor: ActorContext, workspaceId: string): Result<readonly AuditLogRecord[], DomainError> {
  const allowed = allowWorkspace(db, actor, workspaceId);
  if (!allowed.ok) {
    return allowed;
  }
  return ok(
    many(db, "SELECT * FROM audit_logs WHERE workspace_id = ? ORDER BY rowid", workspaceId).map((row) => ({
      id: text(row, "id"),
      workspaceId: text(row, "workspace_id"),
      requestId: text(row, "request_id"),
      event: text(row, "event"),
      reasonCode: textOrNull(row, "reason_code"),
      createdAt: text(row, "created_at"),
    })),
  );
}
