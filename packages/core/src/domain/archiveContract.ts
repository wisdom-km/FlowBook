import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";
import type { CurrencyCode } from "./money";

export interface ArchiveManifest {
  readonly kind: "flowbook" | "flowclaim";
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly entriesCount: number;
  readonly referencedAttachments: readonly string[];
}

export interface FlowclaimBill {
  readonly id: string;
  readonly txDate: string;
  readonly description: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly debitAccountId: string;
  readonly creditAccountId: string;
  readonly attachmentRelPaths: readonly string[];
}

const CURRENCIES = ["CNY", "HKD", "USD", "EUR", "GBP", "SGD", "JPY"] as const;

export function hasZipMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 4) {
    return false;
  }
  const mark = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const local = bytes[2] === 0x03 && bytes[3] === 0x04;
  const empty = bytes[2] === 0x05 && bytes[3] === 0x06;
  return mark && (local || empty);
}

export function isSafeRelativePath(value: string): boolean {
  if (value.length === 0 || value.startsWith("/") || value.startsWith("\\")) {
    return false;
  }
  if (/^[A-Za-z]:/.test(value) || value.includes("\\") || value.includes("\0")) {
    return false;
  }
  return value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

export function isForbiddenArchivePath(value: string): boolean {
  const parts = value.replace(/\\/g, "/").split("/");
  const base = parts[parts.length - 1] ?? "";
  if (base === "sessions.json" || (base.startsWith("chat-sessions-") && base.endsWith(".json")) || base === ".env" || base.startsWith(".env.") || base === "secrets.json") {
    return true;
  }
  if (base.includes("secure-store")) {
    return true;
  }
  return parts.includes("logs");
}

function rejected(message: string): Result<never, DomainError> {
  return err(domainError(REASON.archiveRejected, message));
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

export function readManifest(json: string): Result<ArchiveManifest, DomainError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return rejected(`备份清单不是合法 JSON（${name}）。`);
  }
  const row = record(parsed);
  if (!row) {
    return rejected("备份清单格式不对。");
  }
  if (row.kind !== "flowbook" && row.kind !== "flowclaim") {
    return rejected("备份种类无法识别。");
  }
  if (row.schemaVersion !== 1) {
    return rejected("备份版本不受支持。");
  }
  if (typeof row.exportedAt !== "string" || row.exportedAt.trim().length === 0) {
    return rejected("备份缺少导出时间。");
  }
  if (typeof row.entriesCount !== "number" || !Number.isSafeInteger(row.entriesCount) || row.entriesCount < 0) {
    return rejected("备份条目数无效。");
  }
  if (!Array.isArray(row.referencedAttachments)) {
    return rejected("备份附件清单无效。");
  }
  const paths: string[] = [];
  for (const item of row.referencedAttachments) {
    if (typeof item !== "string" || !isSafeRelativePath(item) || isForbiddenArchivePath(item)) {
      return rejected("备份包含不安全的路径。");
    }
    paths.push(item);
  }
  return ok({
    kind: row.kind,
    schemaVersion: 1,
    exportedAt: row.exportedAt,
    entriesCount: row.entriesCount,
    referencedAttachments: paths,
  });
}

function currencyOf(value: unknown): CurrencyCode | null {
  if (typeof value !== "string") {
    return null;
  }
  for (const code of CURRENCIES) {
    if (code === value) {
      return code;
    }
  }
  return null;
}

export function readFlowclaimBills(json: string): Result<readonly FlowclaimBill[], DomainError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return rejected(`报销清单不是合法 JSON（${name}）。`);
  }
  const row = record(parsed);
  if (!row || !Array.isArray(row.bills)) {
    return rejected("报销清单格式不对。");
  }
  const bills: FlowclaimBill[] = [];
  for (const item of row.bills) {
    const bill = record(item);
    if (!bill) {
      return rejected("报销单据格式不对。");
    }
    const currency = currencyOf(bill.currency);
    if (
      typeof bill.id !== "string" ||
      typeof bill.txDate !== "string" ||
      typeof bill.description !== "string" ||
      typeof bill.amountMinor !== "number" ||
      !Number.isSafeInteger(bill.amountMinor) ||
      bill.amountMinor <= 0 ||
      !currency ||
      typeof bill.debitAccountId !== "string" ||
      typeof bill.creditAccountId !== "string" ||
      !Array.isArray(bill.attachmentRelPaths)
    ) {
      return rejected("报销单据字段无效。");
    }
    const paths: string[] = [];
    for (const rel of bill.attachmentRelPaths) {
      if (typeof rel !== "string" || !isSafeRelativePath(rel) || isForbiddenArchivePath(rel)) {
        return rejected("报销附件路径不安全。");
      }
      paths.push(rel);
    }
    bills.push({
      id: bill.id,
      txDate: bill.txDate,
      description: bill.description,
      amountMinor: bill.amountMinor,
      currency,
      debitAccountId: bill.debitAccountId,
      creditAccountId: bill.creditAccountId,
      attachmentRelPaths: paths,
    });
  }
  return ok(bills);
}
