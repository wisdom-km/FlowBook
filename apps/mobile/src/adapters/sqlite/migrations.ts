import { SCHEMA_V1, SCHEMA_V2 } from "./schemaV1";
import type { SqlExecutor } from "./sqlDriver";
import { integer, rowObject } from "./sqlRows";

export interface MigrationStep {
  readonly version: number;
  readonly name: string;
  readonly up: (db: SqlExecutor) => void;
}

export const MIGRATIONS: readonly MigrationStep[] = [
  { version: 1, name: "core-tables", up: (db) => db.execSync(SCHEMA_V1) },
  { version: 2, name: "line-index-and-audit-lock", up: (db) => db.execSync(SCHEMA_V2) },
];

export function readUserVersion(db: SqlExecutor): number {
  return integer(rowObject(db.getFirstSync("PRAGMA user_version")), "user_version");
}

function setUserVersion(db: SqlExecutor, version: number): void {
  if (!Number.isSafeInteger(version) || version < 0) {
    throw new Error("schema version 必须是非负整数。见 ARCHITECTURE.md 第 9.2 节。");
  }
  db.execSync(`PRAGMA user_version = ${version}`);
}

export function migrate(db: SqlExecutor, steps: readonly MigrationStep[] = MIGRATIONS): void {
  db.execSync("PRAGMA foreign_keys = ON;");
  db.execSync("PRAGMA journal_mode = WAL;");
  let version = readUserVersion(db);
  for (const step of steps) {
    if (step.version <= version) {
      continue;
    }
    if (step.version !== version + 1) {
      throw new Error(`迁移版本从 ${version} 跳到 ${step.version}，必须连续向前。见 ARCHITECTURE.md 第 9.2 节与 F-03。`);
    }
    if (step.name.trim().length === 0) {
      throw new Error("迁移步骤不能为空。见 ARCHITECTURE.md 第 7 节 F-03。");
    }
    db.withTransactionSync(() => {
      step.up(db);
      setUserVersion(db, step.version);
    });
    const stored = readUserVersion(db);
    if (stored !== step.version) {
      throw new Error(`迁移 ${step.version} 没有写上 user_version。见 ARCHITECTURE.md 第 9.2 节。`);
    }
    version = stored;
  }
}
