import {
  SUPPORTED_CURRENCIES,
  addMinor,
  domainError,
  err,
  formatMinor,
  historicalBase,
  nativeBalance,
  ok,
  subtractMinor,
  type Account,
  type CurrencyCode,
  type DomainError,
  type JournalLine,
  type Result,
} from "@flowbook/core";
import type { SqlExecutor } from "../sqlite/sqlDriver";
import { integer, integerOrNull, rowObject, text, textOrNull, type SqlRow } from "../sqlite/sqlRows";
import type { SheetSpec } from "./xlsxWriter";

export const ACCOUNTANT_PERIOD_SCOPE = "e.workspace_id = ? AND e.accrual_period = ? AND e.approval_status IN ('posted', 'approved') AND e.entry_kind <> 'void'";

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const KIND_LABEL: Record<string, string> = {
  standard: "日常",
  transfer: "转账",
  refund: "退款",
  reconcile: "校准",
  lending: "借出",
  borrowing: "借入",
  reimbursement_link: "报销关联",
  void: "冲销",
};
const APPROVAL_LABEL: Record<string, string> = {
  draft: "草稿",
  pending: "待审",
  approved: "已通过",
  rejected: "已拒绝",
  posted: "已入账",
  voided: "已冲销",
};

export function periodOf(period: string | undefined, nowIso: string): Result<string, DomainError> {
  const value = period ?? nowIso.slice(0, 7);
  if (!PERIOD.test(value)) {
    return err(domainError("archive_rejected", "账期必须是 YYYY-MM。"));
  }
  return ok(value);
}

function currencyOf(value: string): CurrencyCode | null {
  return SUPPORTED_CURRENCIES.find((item) => item === value) ?? null;
}

function label(table: Record<string, string>, key: string): string {
  return table[key] ?? key;
}

function sideLabel(direction: string): string | null {
  if (direction === "debit") {
    return "借";
  }
  if (direction === "credit") {
    return "贷";
  }
  return null;
}

function rateText(rate: number): string {
  const sign = rate < 0 ? "-" : "";
  const abs = rate < 0 ? -rate : rate;
  const whole = Math.trunc(abs / 1_000_000);
  const frac = String(abs % 1_000_000).padStart(6, "0");
  return `${sign}${whole}.${frac}`;
}

function rowsOf(db: SqlExecutor, source: string, ...params: string[]): SqlRow[] {
  return db.getAllSync(source, ...params).map((item) => rowObject(item));
}

function journalSheet(db: SqlExecutor, workspaceId: string, period: string, base: CurrencyCode): Result<SheetSpec, DomainError> {
  const rows: string[][] = [["日期", "账期", "类型", "描述", "账户", "借/贷", "金额", "币种", "锁定汇率", "本位币金额", "审批状态"]];
  const source = `SELECT e.tx_date, e.accrual_period, e.entry_kind, e.description, e.approval_status, a.name AS account_name, l.direction, l.amount_minor, l.currency, l.exchange_rate_e6, l.base_amount_minor
    FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id JOIN accounts a ON a.id = l.account_id
    WHERE ${ACCOUNTANT_PERIOD_SCOPE} AND a.workspace_id = e.workspace_id ORDER BY e.tx_date, e.id, l.id`;
  for (const row of rowsOf(db, source, workspaceId, period)) {
    const currency = currencyOf(text(row, "currency"));
    const side = sideLabel(text(row, "direction"));
    if (currency === null || side === null) {
      return err(domainError("archive_rejected", currency === null ? "流水里有不支持的币种。" : "流水里有无法识别的借贷方向。"));
    }
    rows.push([
      text(row, "tx_date"),
      text(row, "accrual_period"),
      label(KIND_LABEL, text(row, "entry_kind")),
      text(row, "description"),
      text(row, "account_name"),
      side,
      formatMinor(integer(row, "amount_minor"), currency),
      currency,
      rateText(integer(row, "exchange_rate_e6")),
      formatMinor(integer(row, "base_amount_minor"), base),
      label(APPROVAL_LABEL, text(row, "approval_status")),
    ]);
  }
  return ok({ name: "流水明细", rows });
}

function lineOf(row: SqlRow): JournalLine {
  const direction = text(row, "direction");
  return {
    id: text(row, "id"),
    entryId: text(row, "entry_id"),
    accountId: text(row, "account_id"),
    direction: direction === "credit" ? "credit" : "debit",
    amountMinor: integer(row, "amount_minor"),
    currency: text(row, "currency") as CurrencyCode,
    exchangeRateE6: integer(row, "exchange_rate_e6"),
    baseAmountMinor: integer(row, "base_amount_minor"),
    taxRateBps: integerOrNull(row, "tax_rate_bps"),
    taxAmountMinor: integerOrNull(row, "tax_amount_minor"),
  };
}

function balanceSheet(db: SqlExecutor, workspaceId: string, base: CurrencyCode): Result<SheetSpec, DomainError> {
  const rows: string[][] = [["账户名", "类型", "原币种余额", "本位币估值"]];
  const accounts = rowsOf(db, `SELECT id, name, group_kind, currency, include_in_net_worth, opening_balance_minor, opening_rate_e6
    FROM accounts WHERE workspace_id = ? AND archived_at IS NULL AND group_kind IN ('receivable', 'liability') ORDER BY name`, workspaceId);
  for (const row of accounts) {
    const currency = currencyOf(text(row, "currency"));
    if (currency === null) {
      return err(domainError("archive_rejected", "应收应付里有不支持的币种。"));
    }
    const account: Account = {
      id: text(row, "id"),
      workspaceId,
      groupKind: text(row, "group_kind") === "liability" ? "liability" : "receivable",
      name: text(row, "name"),
      currency,
      includeInNetWorth: integer(row, "include_in_net_worth") === 1,
      openingBalanceMinor: integer(row, "opening_balance_minor"),
      openingRateE6: integer(row, "opening_rate_e6"),
      billingDay: null,
      dueDay: null,
      archivedAt: null,
    };
    const lines = rowsOf(db, `SELECT id, entry_id, account_id, direction, amount_minor, currency, exchange_rate_e6, base_amount_minor, tax_rate_bps, tax_amount_minor
      FROM journal_lines WHERE account_id = ?`, account.id).map(lineOf);
    rows.push([
      account.name,
      account.groupKind === "receivable" ? "应收" : "应付",
      formatMinor(nativeBalance(account, lines), currency),
      formatMinor(historicalBase(account, lines, base), base),
    ]);
  }
  return ok({ name: "应收应付", rows });
}

function projectSheet(db: SqlExecutor, workspaceId: string, period: string, base: CurrencyCode): SheetSpec {
  const source = `SELECT COALESCE(p.name, '未归属项目') AS project_name, e.id AS entry_id, e.entry_kind, e.approval_status, e.category_kind, e.source, l.direction, l.base_amount_minor
    FROM journal_entries e LEFT JOIN projects p ON p.id = e.project_id AND p.workspace_id = e.workspace_id JOIN journal_lines l ON l.entry_id = e.id
    WHERE ${ACCOUNTANT_PERIOD_SCOPE}`;
  const entries = new Map<string, { project: string; kind: string; approval: string; category: string | null; source: string | null; base: number }>();
  for (const row of rowsOf(db, source, workspaceId, period)) {
    const id = text(row, "entry_id");
    const current = entries.get(id) ?? {
      project: text(row, "project_name"),
      kind: text(row, "entry_kind"),
      approval: text(row, "approval_status"),
      category: row.category_kind === null ? null : text(row, "category_kind"),
      source: row.source === null ? null : text(row, "source"),
      base: 0,
    };
    if (text(row, "direction") === "debit") {
      current.base = addMinor(current.base, integer(row, "base_amount_minor"));
    }
    entries.set(id, current);
  }
  const totals = new Map<string, { income: number; expense: number; refund: number }>();
  for (const entry of entries.values()) {
    const bucket = totals.get(entry.project) ?? { income: 0, expense: 0, refund: 0 };
    const ignored = entry.approval === "voided" || entry.kind === "void" || entry.source === "bad_debt";
    if (!ignored && entry.kind === "refund") {
      bucket.refund = addMinor(bucket.refund, entry.base);
    } else if (!ignored && entry.kind !== "reconcile" && entry.kind !== "transfer" && entry.kind !== "lending" && entry.kind !== "borrowing") {
      if (entry.category === "income") {
        bucket.income = addMinor(bucket.income, entry.base);
      } else if (entry.category === "expense") {
        bucket.expense = addMinor(bucket.expense, entry.base);
      }
    }
    totals.set(entry.project, bucket);
  }
  const rows: string[][] = [["项目", "收入", "净支出", "毛利"]];
  for (const [name, bucket] of totals) {
    const net = subtractMinor(bucket.expense, bucket.refund);
    rows.push([name, formatMinor(bucket.income, base), formatMinor(net, base), formatMinor(subtractMinor(bucket.income, net), base)]);
  }
  return { name: "项目毛利", rows };
}

function claimSheet(db: SqlExecutor, workspaceId: string, period: string): Result<SheetSpec, DomainError> {
  const rows: string[][] = [["来源", "单据", "金额", "审批状态"]];
  const source = `SELECT e.source, e.entry_kind, e.description, e.approval_status, l.amount_minor, l.currency
    FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id AND l.direction = 'debit'
    WHERE ${ACCOUNTANT_PERIOD_SCOPE} AND (e.source IN ('personal_advance', 'flowclaim') OR e.entry_kind = 'reimbursement_link')
    ORDER BY e.tx_date, e.id`;
  for (const row of rowsOf(db, source, workspaceId, period)) {
    const currency = currencyOf(text(row, "currency"));
    if (currency === null) {
      return err(domainError("archive_rejected", "报销清单里有不支持的币种。"));
    }
    const origin = textOrNull(row, "source") ?? "";
    const kind = text(row, "entry_kind");
    const from = origin === "personal_advance" ? "公私垫付" : origin === "flowclaim" ? "员工报销" : kind === "reimbursement_link" ? "报销关联" : origin;
    rows.push([from, text(row, "description"), formatMinor(integer(row, "amount_minor"), currency), label(APPROVAL_LABEL, text(row, "approval_status"))]);
  }
  return ok({ name: "报销清单", rows });
}

export function buildAccountantSheets(db: SqlExecutor, workspaceId: string, period: string, base: CurrencyCode): Result<readonly SheetSpec[], DomainError> {
  const journal = journalSheet(db, workspaceId, period, base);
  if (!journal.ok) {
    return journal;
  }
  const balances = balanceSheet(db, workspaceId, base);
  if (!balances.ok) {
    return balances;
  }
  const claims = claimSheet(db, workspaceId, period);
  if (!claims.ok) {
    return claims;
  }
  return ok([journal.value, balances.value, projectSheet(db, workspaceId, period, base), claims.value]);
}
