import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import type { SqlExecutor, SqlRunResult, SqlValue } from "./sqlDriver";

function wrap(db: SQLiteDatabase): SqlExecutor {
  return {
    serializeSync: () => db.serializeSync(),
    execSync(source: string): void {
      db.execSync(source);
    },
    runSync(source: string, ...params: SqlValue[]): SqlRunResult {
      const result = db.runSync(source, ...params);
      return { changes: result.changes, lastInsertRowId: result.lastInsertRowId };
    },
    getAllSync(source: string, ...params: SqlValue[]): readonly unknown[] {
      return db.getAllSync(source, ...params);
    },
    getFirstSync(source: string, ...params: SqlValue[]): unknown {
      return db.getFirstSync(source, ...params);
    },
    withTransactionSync<T>(task: () => T): T {
      const box: Array<{ readonly value: T }> = [];
      db.withTransactionSync(() => {
        box.push({ value: task() });
      });
      const done = box[0];
      if (!done) {
        throw new Error("SQLite 事务没有执行。");
      }
      return done.value;
    },
    closeSync(): void {
      db.closeSync();
    },
  };
}

export function openExpoSqlExecutor(databasePath: string): SqlExecutor {
  const slash = Math.max(databasePath.lastIndexOf("/"), databasePath.lastIndexOf("\\"));
  if (slash < 0) {
    return wrap(openDatabaseSync(databasePath));
  }
  const directory = databasePath.slice(0, slash);
  const name = databasePath.slice(slash + 1);
  return wrap(openDatabaseSync(name, {}, directory));
}
