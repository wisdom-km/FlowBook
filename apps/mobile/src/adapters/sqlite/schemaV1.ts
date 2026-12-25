export const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('personal', 'company')),
  name TEXT NOT NULL,
  base_currency TEXT NOT NULL,
  theme_key TEXT,
  default_account_id TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  group_kind TEXT NOT NULL CHECK (group_kind IN ('liquid', 'valuation', 'receivable', 'liability')),
  subtype TEXT,
  bank_preset_code TEXT,
  name TEXT NOT NULL,
  card_last4 TEXT CHECK (card_last4 IS NULL OR (length(card_last4) = 4 AND card_last4 NOT GLOB '*[^0-9]*')),
  currency TEXT NOT NULL,
  include_in_net_worth INTEGER NOT NULL CHECK (include_in_net_worth IN (0, 1)),
  opening_balance_minor INTEGER NOT NULL,
  opening_rate_e6 INTEGER NOT NULL,
  credit_limit_minor INTEGER,
  billing_day INTEGER,
  due_day INTEGER,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
  name TEXT NOT NULL,
  icon_key TEXT,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS counterparties (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  entry_kind TEXT NOT NULL CHECK (entry_kind IN ('standard', 'transfer', 'refund', 'reconcile', 'lending', 'borrowing', 'reimbursement_link', 'void')),
  tx_date TEXT NOT NULL,
  accrual_period TEXT NOT NULL,
  description TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id),
  category_kind TEXT CHECK (category_kind IS NULL OR category_kind IN ('expense', 'income')),
  counterparty_id TEXT REFERENCES counterparties(id),
  project_id TEXT REFERENCES projects(id),
  source TEXT,
  import_fingerprint TEXT,
  linked_entry_id TEXT REFERENCES journal_entries(id) DEFERRABLE INITIALLY DEFERRED,
  parent_entry_id TEXT REFERENCES journal_entries(id) DEFERRABLE INITIALLY DEFERRED,
  approval_status TEXT NOT NULL CHECK (approval_status IN ('draft', 'pending', 'approved', 'rejected', 'posted', 'voided')),
  created_by TEXT NOT NULL,
  approved_by TEXT,
  locked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS journal_lines (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  exchange_rate_e6 INTEGER NOT NULL,
  base_amount_minor INTEGER NOT NULL,
  tax_rate_bps INTEGER,
  tax_amount_minor INTEGER
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  rel_path TEXT NOT NULL,
  thumb_rel_path TEXT,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('receipt', 'vat_special', 'vat_normal', 'bank_slip', 'contract', 'other')),
  page_count INTEGER,
  invoice_no TEXT,
  invoice_date TEXT,
  seller_name TEXT,
  buyer_name TEXT,
  net_minor INTEGER,
  tax_minor INTEGER,
  gross_minor INTEGER,
  verified INTEGER NOT NULL CHECK (verified IN (0, 1))
);
CREATE TABLE IF NOT EXISTS entry_tags (
  entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  tag_id TEXT NOT NULL REFERENCES tags(id),
  PRIMARY KEY (entry_id, tag_id)
);
CREATE TABLE IF NOT EXISTS settlement_links (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  from_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  to_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  amount_minor INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS period_locks (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  accrual_period TEXT NOT NULL,
  locked_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, accrual_period)
);
CREATE TABLE IF NOT EXISTS recurring_rules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  rule_kind TEXT NOT NULL CHECK (rule_kind IN ('subscription', 'bill', 'salary')),
  mode TEXT NOT NULL CHECK (mode IN ('auto_post', 'floating_draft')),
  name TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  currency TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('weekly', 'monthly', 'quarterly', 'yearly', 'custom_days')),
  interval_days INTEGER,
  next_run_date TEXT NOT NULL,
  auto_renew INTEGER NOT NULL CHECK (auto_renew IN (0, 1)),
  trial_end_date TEXT,
  to_cancel INTEGER NOT NULL CHECK (to_cancel IN (0, 1)),
  remind_days_before INTEGER NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'cancelled')),
  last_actual_amount_minor INTEGER
);
CREATE TABLE IF NOT EXISTS tax_templates (
  id TEXT PRIMARY KEY,
  workspace_id TEXT REFERENCES workspaces(id),
  name TEXT NOT NULL,
  rate_bps INTEGER NOT NULL,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS fx_rates_cache (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  base_currency TEXT NOT NULL,
  quote_currency TEXT NOT NULL,
  rate_date TEXT NOT NULL,
  rate_e6 INTEGER NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (workspace_id, base_currency, quote_currency, rate_date)
);
CREATE TABLE IF NOT EXISTS merchant_category_overrides (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  merchant_key TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES categories(id),
  updated_at TEXT NOT NULL,
  UNIQUE (workspace_id, merchant_key)
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  request_id TEXT NOT NULL,
  event TEXT NOT NULL,
  reason_code TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_import_fp
  ON journal_entries(workspace_id, import_fingerprint)
  WHERE import_fingerprint IS NOT NULL;
CREATE INDEX IF NOT EXISTS accounts_workspace_id ON accounts(workspace_id);
CREATE INDEX IF NOT EXISTS journal_entries_workspace_period ON journal_entries(workspace_id, accrual_period);
CREATE INDEX IF NOT EXISTS journal_lines_entry_id ON journal_lines(entry_id);
CREATE INDEX IF NOT EXISTS journal_lines_account_id ON journal_lines(account_id);
CREATE INDEX IF NOT EXISTS settlement_links_workspace ON settlement_links(workspace_id);
CREATE INDEX IF NOT EXISTS audit_logs_workspace_created ON audit_logs(workspace_id, created_at);
`;

export const SCHEMA_V2 = `
CREATE INDEX IF NOT EXISTS journal_lines_entry_direction ON journal_lines(entry_id, direction);
CREATE TRIGGER IF NOT EXISTS audit_logs_block_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs append-only');
END;
CREATE TRIGGER IF NOT EXISTS audit_logs_block_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs append-only');
END;
`;

export const SCHEMA_V2_DOWN = `
DROP TRIGGER IF EXISTS audit_logs_block_delete;
DROP TRIGGER IF EXISTS audit_logs_block_update;
DROP INDEX IF EXISTS journal_lines_entry_direction;
`;
