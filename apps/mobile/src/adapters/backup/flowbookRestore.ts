import {
  REASON, DB_SCHEMA_VERSION,
  domainError,
  err,
  isForbiddenArchivePath,
  isSafeRelativePath,
  ok,
  readManifest,
  type AppLogger,
  type DomainError,
  type Result,
} from "@flowbook/core";
import type { FileSystemPort } from "../storage/fileSystemPort";
import { joinPath } from "../storage/pathJoin";
import { checkedReplace, commitRestore, startRestoreJournal, recoverInterruptedRestore } from "./restoreJournal";
import { withBackupLock } from "./backupLock";
import { backupFailed, backupRestored } from "./backupLog";
import { decodeText, encodeText, unpackZip } from "./zipArchive";

export interface FlowbookRestoreInput {
  readonly fs: FileSystemPort;
  readonly packagePath: string;
  readonly dbPath: string;
  readonly filesRoot: string;
  readonly snapshotDir: string;
  readonly now: () => Date;
  readonly prepareDatabase: (tempDbPath: string, attachments: readonly string[]) => void;
  readonly recoveryFiles?: ReadonlyMap<string,Uint8Array>;
  readonly onBeforeSnapshot?: () => void;
  readonly onBeforeReplace?: () => void;
  readonly logger: AppLogger;
  readonly requestId: string;
}

function protectedPreferences(input: FlowbookRestoreInput, bytes: Uint8Array): Uint8Array {
  const read = (data:Uint8Array):Record<string,unknown> => {
    const parsed: unknown = JSON.parse(decodeText(data));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("InvalidPreferences");
    return parsed as Record<string,unknown>;
  };
  const prefs = read(bytes);
  const stored = input.fs.readBytes(joinPath(input.filesRoot,"preferences.json"));
  const current = stored ? read(stored) : {};
  // Authentication belongs to this installation. Never make hidden figures visible on import.
  if (typeof current.biometricLock === "boolean") prefs.biometricLock=current.biometricLock;
  else delete prefs.biometricLock;
  if (current.privacyHidden === true) prefs.privacyHidden=true;
  return encodeText(JSON.stringify(prefs));
}

function restoreStamp(date: Date): string {
  const iso = date.toISOString();
  const day = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}`;
  const time = `${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
  return `${day}-${time}-${iso.slice(20, 23)}`;
}

function pruneSnapshots(fs: FileSystemPort, dir: string): void {
  const names = fs.list(dir).filter((name) => name.startsWith("before-restore-") && name.endsWith(".db")).sort();
  while (names.length > 5) {
    const oldest = names.shift();
    if (oldest) {
      fs.remove(joinPath(dir, oldest));
    }
  }
}

function removeSidecars(fs: FileSystemPort, dbPath: string): void {
  fs.remove(`${dbPath}-wal`);
  fs.remove(`${dbPath}-shm`);
}

function fail(input: FlowbookRestoreInput, cause: string, message: string): Result<number, DomainError> {
  backupFailed(input.logger, input.requestId, "flowbook", cause);
  return err(domainError(REASON.archiveRejected, message));
}

function restoreBody(input: FlowbookRestoreInput): Result<number, DomainError> {
  const raw = input.fs.readBytes(input.packagePath);
  if (!raw) {
    return fail(input, "not_zip", "找不到备份文件。");
  }
  const unpacked = unpackZip(raw, { verifyIntegrity: true });
  if (!unpacked.ok) {
    const cause = unpacked.error.message.includes("魔数") ? "not_zip" : "corrupt_zip";
    backupFailed(input.logger, input.requestId, "flowbook", cause);
    return unpacked;
  }
  for (const name of Object.keys(unpacked.value)) {
    if (!isSafeRelativePath(name) || isForbiddenArchivePath(name)) {
      return fail(input, "unsafe_path", "压缩包包含不安全的路径，现有账本没有改动。");
    }
  }
  const manifestBytes = unpacked.value["manifest.json"];
  const ledger = unpacked.value["ledger.db"];
  if (!manifestBytes || !ledger) {
    return fail(input, "manifest_rejected", "备份缺少清单或账本文件，现有账本没有改动。");
  }
  const version = ledger.length >= 100 ? new DataView(ledger.buffer, ledger.byteOffset).getUint32(60) : 0;
  if (ledger.length < 512 || decodeText(ledger.slice(0, 16)) !== "SQLite format 3\0" ||
      version < 1 || version > DB_SCHEMA_VERSION) {
    return fail(input, "manifest_rejected", "无法打开备份中的数据库，文件为空、损坏或版本不兼容，现有账本没有改动。");
  }
  const manifest = readManifest(decodeText(manifestBytes));
  if (!manifest.ok || manifest.value.kind !== "flowbook") {
    return fail(input, "manifest_rejected", "备份清单无法通过校验，现有账本没有改动。");
  }
  const expected = new Set(["ledger.db","manifest.json",...manifest.value.referencedAttachments]);
  if (unpacked.value["preferences.json"]) expected.add("preferences.json");
  if (manifest.value.entriesCount !== expected.size - 1 || Object.keys(unpacked.value).some(name => !expected.has(name))) {
    return fail(input, "manifest_rejected", "文件与备份清单不一致，已中止恢复。");
  }
  for (const rel of manifest.value.referencedAttachments) {
    if (!/^(attachments|receipts)\//.test(rel) || rel.includes("%") || !isSafeRelativePath(rel)) {
      return fail(input, "unsafe_path", "票据文件位置无效，已中止恢复。");
    }
    if (!unpacked.value[rel]) {
      return fail(input, "missing_attachment", "备份里的票据不完整，现有账本没有改动。");
    }
  }
  const temp = joinPath(input.snapshotDir, "restore-tmp.db");
  input.fs.mkdir(input.snapshotDir);
  removeSidecars(input.fs, temp);
  input.fs.writeBytes(temp, ledger);
  try {
    input.prepareDatabase(temp, manifest.value.referencedAttachments);
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return fail(input, "corrupt_zip", `解出的账本无法打开（${name}），现有账本没有改动。`);
  } finally {
    input.fs.remove(temp);
    removeSidecars(input.fs, temp);
  }
  input.onBeforeSnapshot?.();
  const live = input.fs.readBytes(input.dbPath);
  if (!live) {
    return fail(input, "archive_rejected", "现有账本不存在，已中止恢复。");
  }
  input.fs.writeBytes(joinPath(input.snapshotDir, `before-restore-${restoreStamp(input.now())}.db`), live);
  pruneSnapshots(input.fs, input.snapshotDir);
  const files = new Map(input.recoveryFiles);
  for (const rel of new Set(["preferences.json",...manifest.value.referencedAttachments])) {
    const bytes = unpacked.value[rel];
    if (bytes) files.set(rel,rel === "preferences.json" ? protectedPreferences(input,bytes) : bytes);
  }
  let replacing = false;
  try {
    input.onBeforeReplace?.();
    startRestoreJournal(input,Array.from(files.keys()));
    replacing = true;
    for (const [rel, bytes] of files) checkedReplace(input.fs,joinPath(input.filesRoot,rel),bytes);
    removeSidecars(input.fs,input.dbPath);
    checkedReplace(input.fs,input.dbPath,ledger);
    commitRestore(input);
  } catch {
    let complete = !replacing;
    if (replacing) {
      try { complete = recoverInterruptedRestore(input); }
      catch { complete = false; }
    }
    backupFailed(input.logger, input.requestId, "flowbook", "replace_failed");
    return err(domainError(REASON.archiveRejected, complete ? "替换账本失败，已回滚本次更改。" :
      "恢复未完成，部分文件无法回滚。请保留安全快照并检查可用空间。"));
  }
  backupRestored(input.logger, input.requestId, "flowbook", manifest.value.entriesCount);
  return ok(manifest.value.entriesCount);
}

export function restoreFlowbook(input: FlowbookRestoreInput): Result<number, DomainError> {
  if (input.requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "恢复备份必须带 request_id。"));
  }
  try {
    return withBackupLock(() => restoreBody(input));
  } catch (error) {
    backupFailed(input.logger, input.requestId, "flowbook", "archive_rejected");
    const name = error instanceof Error ? error.name : "Error";
    return err(domainError(REASON.archiveRejected, `恢复备份失败（${name}）。`));
  }
}
