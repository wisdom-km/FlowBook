import { SCHEMA_V3, SCHEMA_V3_DOWN } from "./schemaV3";
import { SCHEMA_V1, SCHEMA_V2, SCHEMA_V2_DOWN } from "./schemaV1";
import type { SqlExecutor } from "./sqlDriver";
import { integer, rowObject } from "./sqlRows";

export interface MigrationStep {
  readonly version: number;
  readonly name: string;
  readonly up: (db: SqlExecutor) => void;
  readonly down?: (db: SqlExecutor) => void;
}

export const MIGRATIONS: readonly MigrationStep[] = [
  { version: 1, name: "core-tables", up: (db) => db.execSync(SCHEMA_V1) },
  {
    version: 2,
    name: "line-index-and-audit-lock",
    up: (db) => db.execSync(SCHEMA_V2),
    down: (db) => db.execSync(SCHEMA_V2_DOWN),
  },
  {
    version: 3,
    name: "local-reminders",
    up: db => db.execSync(SCHEMA_V3),
    down: db => {
      if (db.getFirstSync("SELECT 1 FROM local_reminders LIMIT 1")) throw new Error("提醒表仍有记录，拒绝回退。");
      db.execSync(SCHEMA_V3_DOWN);
    },
  },
  {
    version: 4,
    name: "local-reminder-category",
    up: db => db.execSync(`ALTER TABLE local_reminders ADD COLUMN category TEXT NOT NULL DEFAULT 'reminder'
      CHECK (category IN ('reminder', 'subscription', 'repayment', 'loan'));`),
    down: db => {
      if (db.getFirstSync("SELECT 1 FROM local_reminders WHERE category <> 'reminder' LIMIT 1")) {
        throw new Error("提醒仍含自定义事项类型，回退会丢失类型。");
      }
      db.execSync("ALTER TABLE local_reminders DROP COLUMN category;");
    },
  },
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

export function rollbackMigration(db: SqlExecutor, targetVersion: number, steps: readonly MigrationStep[] = MIGRATIONS): void {
  if (!Number.isSafeInteger(targetVersion) || targetVersion < 0) {
    throw new Error("回退目标必须是非负整数。见 ARCHITECTURE.md 第 9.2 节。");
  }
  const current = readUserVersion(db);
  if (targetVersion > current) {
    throw new Error(`回退目标 ${targetVersion} 高于当前 user_version ${current}。见 ARCHITECTURE.md 第 9.2 节。`);
  }
  if (targetVersion === current) {
    return;
  }
  const downward = steps
    .filter((step) => step.version > targetVersion && step.version <= current)
    .slice()
    .sort((left, right) => right.version - left.version);
  const pending: Array<{ readonly version: number; readonly down: (db: SqlExecutor) => void }> = [];
  let expected = current;
  for (const step of downward) {
    if (step.version !== expected) {
      throw new Error(`回退版本从 ${expected} 跳到 ${step.version}，必须连续向后。见 ARCHITECTURE.md 第 9.2 节。`);
    }
    if (step.down === undefined) {
      throw new Error(`迁移 ${step.version} 没有 down，拒绝回退。见 ARCHITECTURE.md 第 9.2 节。`);
    }
    pending.push({ version: step.version, down: step.down });
    expected = step.version - 1;
  }
  if (expected !== targetVersion) {
    throw new Error(`回退停在 ${expected}，没有到达 ${targetVersion}。见 ARCHITECTURE.md 第 9.2 节。`);
  }
  db.withTransactionSync(() => {
    for (const step of pending) {
      step.down(db);
      setUserVersion(db, step.version - 1);
    }
  });
  const stored = readUserVersion(db);
  if (stored !== targetVersion) {
    throw new Error(`回退后 user_version 是 ${stored}，不是 ${targetVersion}。见 ARCHITECTURE.md 第 9.2 节。`);
  }
}
