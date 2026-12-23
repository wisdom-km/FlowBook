export type SqlCell = string | number | bigint | null;

export interface SqlRow {
  readonly [key: string]: SqlCell;
}

export function rowObject(value: unknown): SqlRow {
  if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("SQLite 行不是对象。");
  }
  const row: { [key: string]: SqlCell } = {};
  for (const [key, cell] of Object.entries(value)) {
    if (cell === null || typeof cell === "string" || typeof cell === "number" || typeof cell === "bigint") {
      row[key] = cell;
      continue;
    }
    throw new Error(`列 ${key} 的类型不受支持。`);
  }
  return row;
}

export function text(row: SqlRow, key: string): string {
  const value = row[key];
  if (typeof value !== "string") {
    throw new Error(`列 ${key} 不是文本。`);
  }
  return value;
}

export function textOrNull(row: SqlRow, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw new Error(`列 ${key} 不是文本。`);
  }
  return value;
}

export function integer(row: SqlRow, key: string): number {
  const value = row[key];
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === "bigint" && value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)) {
    return Number(value);
  }
  throw new Error(`列 ${key} 不是安全整数。`);
}

export function integerOrNull(row: SqlRow, key: string): number | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  return integer(row, key);
}

export function bit(value: boolean): number {
  return value ? 1 : 0;
}

export function flag(row: SqlRow, key: string): boolean {
  return integer(row, key) === 1;
}
