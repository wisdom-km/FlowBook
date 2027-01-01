import { ok, postJournalEntry, type ActorContext, type AppLogger, type LedgerStore } from "@flowbook/core";
import type { FileSystemPort } from "../storage/fileSystemPort";
import { joinPath } from "../storage/pathJoin";
import type { SqlExecutor } from "./sqlDriver";
import { integer, rowObject, text } from "./sqlRows";

export const TEST_SIZES = [100, 1000, 5000, 10000] as const;
export interface TestDataDependencies {
  readonly store: LedgerStore;
  readonly actor: ActorContext;
  readonly logger: AppLogger;
  readonly now: () => string;
  readonly requestId: () => string;
  readonly entryId: () => string;
}
type TestFiles = FileSystemPort & { removeDirectory(path: string): void };
const failure = (message: string) => ({ ok: false as const, message });

export function initializeTestData(db: SqlExecutor): void {
  // Only the fixed, private test database is provisioned with this table.
  db.execSync(`CREATE TABLE IF NOT EXISTS test_space_epoch (
    slot INTEGER PRIMARY KEY CHECK (slot = 1), generation INTEGER NOT NULL CHECK (generation > 0)
  );
  INSERT OR IGNORE INTO test_space_epoch VALUES (1, 1);
  CREATE TABLE IF NOT EXISTS test_import_batches (
    id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    row_count INTEGER NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sandbox_entry_source ON journal_entries(workspace_id, source);
  CREATE INDEX IF NOT EXISTS sandbox_entry_parent ON journal_entries(parent_entry_id);
  CREATE INDEX IF NOT EXISTS sandbox_entry_link ON journal_entries(linked_entry_id);
  CREATE INDEX IF NOT EXISTS sandbox_settlement_from ON settlement_links(from_entry_id);
  CREATE INDEX IF NOT EXISTS sandbox_settlement_to ON settlement_links(to_entry_id);
  CREATE INDEX IF NOT EXISTS sandbox_attachment_entry ON attachments(entry_id);`);
}
function generation(db: SqlExecutor): number {
  return integer(rowObject(db.getFirstSync("SELECT generation FROM test_space_epoch WHERE slot = 1")), "generation");
}
function tally(db: SqlExecutor, table: "journal_entries" | "attachments" | "recurring_rules" | "local_reminders" | "test_import_batches"): number {
  return integer(rowObject(db.getFirstSync(`SELECT COUNT(*) AS total FROM ${table}`)), "total");
}

export function openTestDataService(db: SqlExecutor, deps: TestDataDependencies, root: string, fs: TestFiles) {
  const epoch = generation(db);
  const filesRoot = joinPath(root, `files-${epoch}`);
  const active = () => generation(db) === epoch;
  const count = () => ({ entries: tally(db, "journal_entries"), attachments: tally(db, "attachments"),
    reminders: tally(db, "recurring_rules") + tally(db, "local_reminders"), batches: tally(db, "test_import_batches") });
  let pending: { token: string; action: "reset"; counts: ReturnType<typeof count> } |
    { token: string; action: "undo"; id: string; entries: number } | null = null;
  function log(event: string, requestId: string, fields?: { count?: number; reason_code?: string }): void {
    deps.logger.info(event, requestId, "mobile.testspace", fields);
  }
  function cleanup(): boolean {
    const current = generation(db);
    let children: readonly string[];
    try {
      children = fs.list(root);
    } catch {
      log("test_space_cleanup_pending", deps.requestId(), { reason_code: "root_unavailable" });
      return false;
    }
    let complete = true;
    for (const name of children) {
      const match = /^files-([1-9]\d*)$/.exec(name);
      if (!match || Number(match[1]) >= current) continue;
      try {
        fs.removeDirectory(joinPath(root, name));
      } catch {
        complete = false;
        log("test_space_cleanup_pending", deps.requestId(), { reason_code: "retired_directory" });
      }
    }
    return complete;
  }
  const cleanupPending = !cleanup();

  function listBatches() {
    return db.getAllSync("SELECT * FROM test_import_batches ORDER BY rowid DESC").map(value => {
      const row = rowObject(value);
      return { id: text(row, "id"), workspaceId: text(row, "workspace_id"), entries: integer(row, "row_count"),
        createdAt: text(row, "created_at") };
    });
  }
  function inspectBatch(id: string) {
    if (!active()) return failure("测试空间已重置，请重新打开。");
    const batch = listBatches().find(item => item.id === id);
    if (!batch || !deps.actor.authorizedWorkspaceIds.includes(batch.workspaceId)) return failure("找不到这批测试导入。");
    const blocked = db.getFirstSync(`SELECT e.id FROM journal_entries e
      WHERE e.workspace_id = ? AND e.source = ? AND (
        e.approval_status <> 'posted' OR e.entry_kind <> 'standard' OR e.parent_entry_id IS NOT NULL OR e.linked_entry_id IS NOT NULL
        OR EXISTS(SELECT 1 FROM journal_entries r WHERE r.parent_entry_id = e.id OR r.linked_entry_id = e.id)
        OR EXISTS(SELECT 1 FROM settlement_links s WHERE s.from_entry_id = e.id OR s.to_entry_id = e.id)
        OR EXISTS(SELECT 1 FROM period_locks p WHERE p.workspace_id = e.workspace_id AND p.accrual_period = e.accrual_period)
        OR EXISTS(SELECT 1 FROM attachments a WHERE a.entry_id = e.id)
      ) LIMIT 1`, batch.workspaceId, id);
    if (blocked) return failure("这批数据有更正、核销、封账或凭证关联，无法单独撤销。");
    const rows = rowObject(db.getFirstSync("SELECT COUNT(*) AS total FROM journal_entries WHERE workspace_id = ? AND source = ?", batch.workspaceId, id));
    if (integer(rows, "total") !== batch.entries) return failure("这批数据已变化，请核对后再试。");
    return { ok: true as const, ...batch };
  }

  return {
    filesRoot,
    cleanupPending,
    active,
    listBatches,
    previewReset() {
      const counts = count();
      const token = deps.requestId();
      pending = { token, action: "reset", counts };
      return { token, ...counts };
    },
    confirmReset(token: string) {
      const requestId = deps.requestId();
      const preview = pending;
      pending = null;
      if (!active() || preview?.action !== "reset" || preview.token !== token) return failure("预览已失效，请重新预览。");
      try {
        const reset = db.withTransactionSync(() => {
          if (JSON.stringify(count()) !== JSON.stringify(preview.counts)) return false;
          db.execSync(`DELETE FROM attachments;
            DELETE FROM settlement_links;
            DELETE FROM entry_tags;
            DELETE FROM journal_lines;
            DELETE FROM journal_entries;
            DELETE FROM test_import_batches;
            DELETE FROM recurring_rules;
            DELETE FROM local_reminders;
            DELETE FROM period_locks;
            UPDATE test_space_epoch SET generation = generation + 1 WHERE slot = 1;`);
          return true;
        });
        if (!reset) return failure("测试记录已变化，请重新预览。");
      } catch {
        log("test_space_change_failed", requestId, { reason_code: "reset_rolled_back" });
        return failure("测试重置失败，已有记录保留。");
      }
      const cleanupPending = !cleanup();
      log("test_space_reset", requestId, { count: preview.counts.entries });
      return { ok: true as const, cleanupPending };
    },
    generate(workspaceId: string, size: number) {
      const requestId = deps.requestId();
      if (!active() || !TEST_SIZES.some(allowed => allowed === size)) return failure("请选择受支持的测试样本数量。");
      const workspace = deps.store.getWorkspace(deps.actor, workspaceId);
      const accountResult = deps.store.listAccounts(deps.actor, workspaceId);
      if (!workspace.ok || !accountResult.ok) return failure("请选择可用的测试账本。");
      const currency = workspace.value.baseCurrency;
      const accounts = accountResult.value.filter(account => account.currency === currency && account.archivedAt === null);
      const cash = accounts.find(account => account.groupKind === "liquid" && account.includeInNetWorth);
      const income = accounts.find(account => account.name === "日常收入" && !account.includeInNetWorth);
      const expense = accounts.find(account => account.name === "日常支出" && !account.includeInNetWorth);
      if (!cash || !income || !expense) return failure("请先配置同币种测试资金账户和收支科目。");
      const batchId = `test-import-${deps.entryId()}`;
      const nowIso = deps.now();
      const date = nowIso.slice(0, 10);
      const ctx = { actor: deps.actor, requestId, logger: deps.logger, nowIso };
      try {
        const saved = deps.store.runInTransaction(tx => {
          db.runSync("INSERT INTO test_import_batches VALUES (?, ?, ?, ?)", batchId, workspaceId, size, nowIso);
          for (let i = 0; i < 2; i++) {
            const incoming = i % 2 === 0;
            const amountMinor = incoming ? 500 : 100;
            const id = `${batchId}-${i + 1}`;
            const baseLine = { amountMinor, currency, baseAmountMinor: amountMinor, exchangeRateE6: 1_000_000,
              taxRateBps: null, taxAmountMinor: null };
            const posted = postJournalEntry(tx, ctx, {
              id, workspaceId, txDate: date, accrualPeriod: date.slice(0, 7), description: `合成样本 ${i + 1}`,
              entryKind: "standard", categoryId: null, categoryKind: incoming ? "income" : "expense", source: batchId,
              parentEntryId: null, linkedEntryId: null, importFingerprint: id, approvalStatus: "posted",
              lines: [
                { ...baseLine, id: `${id}-d`, accountId: incoming ? cash.id : expense.id, direction: "debit" },
                { ...baseLine, id: `${id}-c`, accountId: incoming ? income.id : cash.id, direction: "credit" },
              ],
            });
            if (!posted.ok) return posted;
          }
          // Both templates are posted through the core before copying equal, synthetic rows.
          // The transaction also rolls back the templates if a bulk write fails.
          const sequence = `WITH RECURSIVE sample(i) AS (
            SELECT 3 UNION ALL SELECT i + 1 FROM sample WHERE i < ?
          )`;
          const source = "CASE WHEN sample.i % 2 = 1 THEN ? ELSE ? END";
          db.runSync(`${sequence}
            INSERT INTO journal_entries (
              id, workspace_id, entry_kind, tx_date, accrual_period, description, category_id, category_kind,
              source, import_fingerprint, linked_entry_id, parent_entry_id, approval_status, created_by, created_at, updated_at
            )
            SELECT ? || sample.i, e.workspace_id, e.entry_kind, e.tx_date, e.accrual_period, '合成样本 ' || sample.i,
              e.category_id, e.category_kind, e.source, ? || sample.i, e.linked_entry_id, e.parent_entry_id,
              e.approval_status, e.created_by, e.created_at, e.updated_at
            FROM sample JOIN journal_entries e ON e.id = ${source}`,
            size, batchId + "-", batchId + "-", batchId + "-1", batchId + "-2");
          db.runSync(`${sequence}
            INSERT INTO journal_lines (
              id, entry_id, account_id, direction, amount_minor, currency, exchange_rate_e6, base_amount_minor, tax_rate_bps, tax_amount_minor
            )
            SELECT ? || sample.i || CASE WHEN l.direction = 'debit' THEN '-d' ELSE '-c' END,
              ? || sample.i, l.account_id, l.direction, l.amount_minor, l.currency,
              l.exchange_rate_e6, l.base_amount_minor, l.tax_rate_bps, l.tax_amount_minor
            FROM sample JOIN journal_lines l ON l.entry_id = ${source}`,
            size, batchId + "-", batchId + "-", batchId + "-1", batchId + "-2");
          return ok(size);
        });
        if (!saved.ok) return failure(saved.error.message);
      } catch {
        log("test_space_change_failed", requestId, { reason_code: "import_rolled_back" });
        return failure("测试导入失败，没有留下部分记录。");
      }
      log("test_space_imported", requestId, { count: size });
      return { ok: true as const, id: batchId, entries: size };
    },
    previewUndo(id: string) {
      const batch = inspectBatch(id);
      if (!batch.ok) return batch;
      const token = deps.requestId();
      pending = { token, action: "undo", id, entries: batch.entries };
      return { ...batch, token };
    },
    confirmUndo(token: string) {
      const preview = pending;
      pending = null;
      if (preview?.action !== "undo" || preview.token !== token) return failure("预览已失效，请重新预览。");
      const requestId = deps.requestId();
      try {
        const result = db.withTransactionSync(() => {
          const batch = inspectBatch(preview.id);
          if (!batch.ok) return batch;
          const scope = "SELECT id FROM journal_entries WHERE workspace_id = ? AND source = ?";
          db.runSync(`DELETE FROM entry_tags WHERE entry_id IN (${scope})`, batch.workspaceId, batch.id);
          db.runSync(`DELETE FROM journal_lines WHERE entry_id IN (${scope})`, batch.workspaceId, batch.id);
          db.runSync("DELETE FROM journal_entries WHERE workspace_id = ? AND source = ?", batch.workspaceId, batch.id);
          db.runSync("DELETE FROM test_import_batches WHERE id = ?", batch.id);
          return { ok: true as const };
        });
        if (result.ok) log("test_space_import_undone", requestId, { count: preview.entries });
        return result;
      } catch {
        log("test_space_change_failed", requestId, { reason_code: "undo_rolled_back" });
        return failure("撤销失败，记录仍保留。");
      }
    },
  };
}
export type TestDataService = ReturnType<typeof openTestDataService>;
