import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DB_SCHEMA_VERSION } from "@flowbook/core";
import { MIGRATIONS, migrate, readUserVersion, rollbackMigration } from "../src/adapters/sqlite/migrations";
import { integer, rowObject, text } from "../src/adapters/sqlite/sqlRows";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";

const opened: Array<{ db: SqlExecutor; dir: string }> = [];

function fileDb(): { db: SqlExecutor; dir: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-migrate-"));
  const db = openNodeSqlExecutor(path.join(dir, "ledger.db"));
  opened.push({ db, dir });
  return { db, dir };
}

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.db.closeSync();
    rmSync(item.dir, { recursive: true, force: true });
  }
});

function pragma(db: SqlExecutor, source: string, key: string): string | number {
  const row = rowObject(db.getFirstSync(source));
  const value = row[key];
  if (typeof value === "string" || typeof value === "number") {
    return value;
  }
  throw new Error(`PRAGMA ${key} 没有返回文本或整数。`);
}

describe("sqlite migrations", () => {
  it("opens a file database in WAL with foreign keys on", () => {
    const { db } = fileDb();
    migrate(db);
    expect(pragma(db, "PRAGMA journal_mode", "journal_mode")).toBe("wal");
    expect(pragma(db, "PRAGMA foreign_keys", "foreign_keys")).toBe(1);
    expect(readUserVersion(db)).toBe(DB_SCHEMA_VERSION);
  });

  it("is idempotent and keeps rows when a later migration runs", () => {
    const { db } = fileDb();
    migrate(db, MIGRATIONS.filter((step) => step.version === 1));
    db.runSync(
      `INSERT INTO workspaces (id, type, name, base_currency, theme_key, default_account_id, created_at, archived_at)
       VALUES (?, 'personal', 'kept', 'CNY', NULL, NULL, '2026-12-23T00:00:00.000Z', NULL)`,
      "ws-keep",
    );
    migrate(db);
    migrate(db);
    expect(readUserVersion(db)).toBe(DB_SCHEMA_VERSION);
    const row = rowObject(db.getFirstSync("SELECT name FROM workspaces WHERE id = ?", "ws-keep"));
    expect(text(row, "name")).toBe("kept");
    const index = rowObject(
      db.getFirstSync("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?", "journal_lines_entry_direction"),
    );
    expect(text(index, "name")).toBe("journal_lines_entry_direction");
    const tables = db
      .getAllSync("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .map((item) => text(rowObject(item), "name"))
      .sort();
    expect(tables).toEqual([
      "accounts",
      "attachments",
      "audit_logs",
      "categories",
      "counterparties",
      "entry_tags",
      "fx_rates_cache",
      "journal_entries",
      "journal_lines",
      "local_reminders",
      "merchant_category_overrides",
      "period_locks",
      "projects",
      "recurring_rules",
      "settlement_links",
      "tags",
      "tax_templates",
      "workspaces",
    ]);
    expect(integer(rowObject(db.getFirstSync("SELECT COUNT(*) AS n FROM workspaces")), "n")).toBe(1);
  });

  it("upgrades real v3 reminders to the ordinary type and prevents a lossy downgrade", () => {
    const { db } = fileDb();
    migrate(db, MIGRATIONS.filter(step => step.version <= 3));
    expect(readUserVersion(db)).toBe(3);
    db.runSync("INSERT INTO workspaces(id,type,name,base_currency,created_at) VALUES ('p','personal','Fixture','CNY','2026-12-26')");
    db.runSync("INSERT INTO local_reminders VALUES ('r','p','Legacy','2026-12-29','09:00',100,200,3,'attempted')");
    migrate(db);
    expect(readUserVersion(db)).toBe(4);
    expect(db.getFirstSync("SELECT category, due_at, notify_at, revision, state FROM local_reminders"))
      .toEqual({ category: "reminder", due_at: 100, notify_at: 200, revision: 3, state: "attempted" });
    expect(() => db.runSync("UPDATE local_reminders SET category='invalid'")).toThrow(/CHECK/);
    db.runSync("UPDATE local_reminders SET category='loan'");
    expect(() => rollbackMigration(db, 3)).toThrow(/丢失类型/);
    expect(readUserVersion(db)).toBe(4);
    db.runSync("UPDATE local_reminders SET category='reminder'");
    rollbackMigration(db, 3);
    expect(readUserVersion(db)).toBe(3);
    expect(db.getFirstSync("SELECT title, revision, state FROM local_reminders"))
      .toEqual({ title: "Legacy", revision: 3, state: "attempted" });
  });

  it("rejects a dangling foreign key", () => {
    const { db } = fileDb();
    migrate(db);
    expect(() =>
      db.runSync(
        `INSERT INTO accounts (
          id, workspace_id, group_kind, subtype, bank_preset_code, name, card_last4, currency, include_in_net_worth,
          opening_balance_minor, opening_rate_e6, credit_limit_minor, billing_day, due_day, archived_at
        ) VALUES ('acc-x', 'missing', 'liquid', NULL, NULL, 'x', NULL, 'CNY', 1, 0, 1000000, NULL, NULL, NULL, NULL)`,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(integer(rowObject(db.getFirstSync("SELECT COUNT(*) AS n FROM accounts")), "n")).toBe(0);
  });
});
