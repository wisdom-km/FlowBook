export type SqlValue = string | number | null;

export interface SqlRunResult {
  readonly changes: number;
  readonly lastInsertRowId: number;
}

export interface SqlExecutor {
  serializeSync?(): Uint8Array;
  execSync(source: string): void;
  runSync(source: string, ...params: SqlValue[]): SqlRunResult;
  getAllSync(source: string, ...params: SqlValue[]): readonly unknown[];
  getFirstSync(source: string, ...params: SqlValue[]): unknown;
  withTransactionSync<T>(task: () => T): T;
  closeSync(): void;
}
