import {
  REASON,
  SUPPORTED_CURRENCIES,
  domainError,
  err,
  isForbiddenArchivePath,
  isSafeRelativePath,
  ok,
  type AppLogger,
  type CurrencyCode,
  type DomainError,
  type Result,
} from "@flowbook/core";
import { withBackupLock } from "../backup/backupLock";
import { backupExported, backupFailed } from "../backup/backupLog";
import { encodeText, packZip } from "../backup/zipArchive";
import type { SqlExecutor } from "../sqlite/sqlDriver";
import { rowObject, text } from "../sqlite/sqlRows";
import type { FileSystemPort } from "../storage/fileSystemPort";
import { joinPath } from "../storage/pathJoin";
import { ACCOUNTANT_PERIOD_SCOPE, buildAccountantSheets, periodOf } from "./accountantSheets";
import { writeXlsx } from "./xlsxWriter";
import type { Zippable } from "fflate";

export interface AccountantPackInput {
  readonly fs: FileSystemPort;
  readonly db: SqlExecutor;
  readonly filesRoot: string;
  readonly workspaceId: string;
  readonly period?: string;
  readonly nowIso: string;
  readonly requestId: string;
  readonly logger: AppLogger;
}

export interface AccountantPack {
  readonly bytes: Uint8Array;
  readonly filename: string;
  readonly entries: number;
}

function fileName(workspaceName: string, period: string): string {
  const safe = workspaceName.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^\.+/, "");
  const label = safe.length === 0 ? "company" : safe;
  return `FlowBook-Accountant-${label}-${period}.zip`;
}

function referenced(db: SqlExecutor, workspaceId: string, period: string): Result<readonly string[], DomainError> {
  const paths: string[] = [];
  const source = `SELECT DISTINCT att.rel_path, EXISTS (
    SELECT 1 FROM attachments other JOIN journal_entries oe ON oe.id = other.entry_id
    WHERE lower(other.rel_path) = lower(att.rel_path)
      AND (other.workspace_id <> att.workspace_id OR oe.workspace_id <> att.workspace_id)
  ) AS cross_book
  FROM attachments att JOIN journal_entries e ON e.id = att.entry_id AND e.workspace_id = att.workspace_id
  WHERE ${ACCOUNTANT_PERIOD_SCOPE} ORDER BY att.rel_path`;
  for (const item of db.getAllSync(source, workspaceId, period)) {
    const rel = text(rowObject(item), "rel_path");
    const reserved = /^(?:manifest\.json|ledger-[^/]*\.xlsx)$/i.test(rel);
    if (!isSafeRelativePath(rel) || isForbiddenArchivePath(rel) || reserved || rowObject(item).cross_book !== 0) {
      return err(domainError(REASON.archiveRejected, "公司账本引用了不允许打包的路径。"));
    }
    paths.push(rel);
  }
  return ok(paths);
}

function packBody(input: AccountantPackInput): Result<AccountantPack, DomainError> {
  const row = input.db.getFirstSync("SELECT type, name, base_currency FROM workspaces WHERE id = ?", input.workspaceId);
  if (row === null || row === undefined) {
    backupFailed(input.logger, input.requestId, "accountant_pack", "not_found");
    return err(domainError(REASON.notFound, "找不到要打包的账本。"));
  }
  const workspace = rowObject(row);
  if (text(workspace, "type") !== "company") {
    backupFailed(input.logger, input.requestId, "accountant_pack", "workspace_not_company");
    return err(domainError(REASON.archiveRejected, "会计包只接受公司账本，个人账本不会打包。"));
  }
  const period = periodOf(input.period, input.nowIso);
  if (!period.ok) {
    backupFailed(input.logger, input.requestId, "accountant_pack", "period_rejected");
    return period;
  }
  const base = SUPPORTED_CURRENCIES.find((item) => item === text(workspace, "base_currency"));
  if (base === undefined) {
    backupFailed(input.logger, input.requestId, "accountant_pack", "currency_rejected");
    return err(domainError(REASON.archiveRejected, "公司本位币不受支持。"));
  }
  const sheets = buildAccountantSheets(input.db, input.workspaceId, period.value, base as CurrencyCode);
  if (!sheets.ok) {
    backupFailed(input.logger, input.requestId, "accountant_pack", "sheet_rejected");
    return sheets;
  }
  const paths = referenced(input.db, input.workspaceId, period.value);
  if (!paths.ok) {
    backupFailed(input.logger, input.requestId, "accountant_pack", "unsafe_path");
    return paths;
  }
  const files: Zippable = {
    [`ledger-${period.value}.xlsx`]: writeXlsx(sheets.value),
  };
  for (const rel of paths.value) {
    const bytes = input.fs.readBytes(joinPath(input.filesRoot, rel));
    if (!bytes) {
      backupFailed(input.logger, input.requestId, "accountant_pack", "missing_attachment");
      return err(domainError(REASON.archiveRejected, "公司引用的票据文件缺失，已中止打包。"));
    }
    files[rel] = rel.toLowerCase().endsWith(".pdf") ? [bytes, { level: 0 }] : bytes;
  }
  const entries = Object.keys(files).length + 1;
  files["manifest.json"] = encodeText(JSON.stringify({
    kind: "accountant_pack",
    schemaVersion: 1,
    workspaceId: input.workspaceId,
    period: period.value,
    exportedAt: input.nowIso,
    entriesCount: entries,
    referencedAttachments: paths.value,
  }));
  const packed = { bytes: packZip(files), filename: fileName(text(workspace, "name"), period.value), entries };
  backupExported(input.logger, input.requestId, "accountant_pack", entries);
  return ok(packed);
}

export function exportAccountantPack(input: AccountantPackInput): Result<AccountantPack, DomainError> {
  if (input.requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "会计打包必须带 request_id。"));
  }
  try {
    return withBackupLock(() => packBody(input));
  } catch (error) {
    backupFailed(input.logger, input.requestId, "accountant_pack", "archive_rejected");
    const name = error instanceof Error ? error.name : "Error";
    return err(domainError(REASON.archiveRejected, `会计打包失败（${name}）。`));
  }
}
