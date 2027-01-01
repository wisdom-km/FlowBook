import {
  REASON,
  domainError,
  err,
  isForbiddenArchivePath,
  isSafeRelativePath,
  ok,
  type AppLogger,
  type DomainError,
  type Result,
} from "@flowbook/core";
import type { SqlExecutor } from "../sqlite/sqlDriver";
import type { FileSystemPort } from "../storage/fileSystemPort";
import { joinPath } from "../storage/pathJoin";
import { withBackupLock } from "./backupLock";
import { backupExported, backupFailed } from "./backupLog";
import { encodeText, packZip } from "./zipArchive";

const IMAGE = /\.(jpg|jpeg|png|webp|gif)$/i;
const PDF = /\.pdf$/i;
const IMAGE_LIMIT = 524288;

export interface ImageCompressor {
  compress(bytes: Uint8Array, relPath: string): Uint8Array;
}

export interface FlowbookExportInput {
  readonly fs: FileSystemPort;
  readonly db: SqlExecutor;
  readonly dbPath: string;
  readonly filesRoot: string;
  readonly nowIso: string;
  readonly requestId: string;
  readonly logger: AppLogger;
  readonly imageCompressor: ImageCompressor;
}

export interface FlowbookPackage {
  readonly bytes: Uint8Array;
  readonly entries: number;
}

function quoteSql(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function relPathOf(row: unknown): string | null {
  if (!row || typeof row !== "object") {
    return null;
  }
  const value = (row as Record<string, unknown>).rel_path;
  return typeof value === "string" ? value : null;
}

function copyDatabase(db: SqlExecutor, fs: FileSystemPort, dbPath: string): Uint8Array {
  db.execSync("PRAGMA wal_checkpoint(TRUNCATE);");
  // Expo owns file URI resolution. Export a consistent SQLite image without passing a URI to VACUUM.
  if (db.serializeSync) {
    const bytes = db.serializeSync();
    if (bytes.byteLength < 100) throw Error("InvalidSnapshot");
    return bytes;
  }
  const copy = `${dbPath}.export-copy`;
  fs.remove(copy);
  db.execSync(`VACUUM INTO ${quoteSql(copy)};`);
  const bytes = fs.readBytes(copy);
  fs.remove(copy);
  if (!bytes) {
    throw new Error("一致性副本是空的。");
  }
  return bytes;
}

function referencedPaths(db: SqlExecutor): Result<readonly string[], DomainError> {
  const paths: string[] = [];
  for (const row of db.getAllSync("SELECT rel_path FROM attachments")) {
    const rel = relPathOf(row);
    if (!rel || !isSafeRelativePath(rel) || isForbiddenArchivePath(rel)) {
      return err(domainError(REASON.archiveRejected, "账本引用了不允许打包的路径。"));
    }
    paths.push(rel);
  }
  return ok(paths);
}

function fileBytes(bytes: Uint8Array, rel: string, compressor: ImageCompressor): Uint8Array {
  if (PDF.test(rel)) {
    return bytes;
  }
  if (IMAGE.test(rel) && bytes.byteLength > IMAGE_LIMIT) {
    return compressor.compress(bytes, rel);
  }
  return bytes;
}

function exportBody(input: FlowbookExportInput): Result<FlowbookPackage, DomainError> {
  const paths = referencedPaths(input.db);
  if (!paths.ok) {
    backupFailed(input.logger, input.requestId, "flowbook", "unsafe_path");
    return paths;
  }
  const files: Record<string, Uint8Array> = {
    "ledger.db": copyDatabase(input.db, input.fs, input.dbPath),
  };
  const preferences = input.fs.readBytes(joinPath(input.filesRoot, "preferences.json"));
  if (preferences) {
    files["preferences.json"] = preferences;
  }
  for (const rel of paths.value) {
    const bytes = input.fs.readBytes(joinPath(input.filesRoot, rel));
    if (!bytes) {
      backupFailed(input.logger, input.requestId, "flowbook", "missing_attachment");
      return err(domainError(REASON.archiveRejected, "引用的票据文件缺失，已中止导出。"));
    }
    files[rel] = fileBytes(bytes, rel, input.imageCompressor);
  }
  const entries = Object.keys(files).length;
  files["manifest.json"] = encodeText(JSON.stringify({
    kind: "flowbook",
    schemaVersion: 1,
    exportedAt: input.nowIso,
    entriesCount: entries,
    referencedAttachments: paths.value,
  }));
  const packed = { bytes: packZip(files), entries };
  backupExported(input.logger, input.requestId, "flowbook", entries);
  return ok(packed);
}

export function exportFlowbook(input: FlowbookExportInput): Result<FlowbookPackage, DomainError> {
  if (input.requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "导出备份必须带 request_id。"));
  }
  try {
    return withBackupLock(() => exportBody(input));
  } catch (error) {
    backupFailed(input.logger, input.requestId, "flowbook", "archive_rejected");
    const name = error instanceof Error ? error.name : "Error";
    return err(domainError(REASON.archiveRejected, `导出备份失败（${name}）。`));
  }
}
