import { DatabaseSync } from "node:sqlite";
import type { SqlExecutor, SqlRunResult, SqlValue } from "../src/adapters/sqlite/sqlDriver";

function count(value: number | bigint): number {
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === "bigint") {
    const next = Number(value);
    if (Number.isSafeInteger(next)) {
      return next;
    }
  }
  throw new Error("SQLite 变更计数不是安全整数。");
}

function rollback(db: DatabaseSync, error: unknown): void {
  try {
    db.exec("ROLLBACK");
  } catch (rollbackError) {
    const original = error instanceof Error ? error.message : "未知错误";
    const rolled = rollbackError instanceof Error ? rollbackError.message : "未知回滚错误";
    throw new Error(`事务回滚失败：${rolled}。原错误：${original}`);
  }
}

export function openNodeSqlExecutor(filename: string): SqlExecutor {
  const db = new DatabaseSync(filename);
  return {
    execSync(source: string): void {
      db.exec(source);
    },
    runSync(source: string, ...params: SqlValue[]): SqlRunResult {
      const result = db.prepare(source).run(...params);
      return { changes: count(result.changes), lastInsertRowId: count(result.lastInsertRowid) };
    },
    getAllSync(source: string, ...params: SqlValue[]): readonly unknown[] {
      return db.prepare(source).all(...params);
    },
    getFirstSync(source: string, ...params: SqlValue[]): unknown {
      const row = db.prepare(source).get(...params);
      return row === undefined ? null : row;
    },
    withTransactionSync<T>(task: () => T): T {
      db.exec("BEGIN");
      try {
        const value = task();
        db.exec("COMMIT");
        return value;
      } catch (error) {
        rollback(db, error);
        throw error;
      }
    },
    closeSync(): void {
      db.close();
    },
  };
}
