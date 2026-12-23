import {
  REASON,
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
import { withBackupLock } from "./backupLock";
import { backupFailed, backupRestored } from "./backupLog";
import { decodeText, unpackZip } from "./zipArchive";

export interface FlowbookRestoreInput {
  readonly fs: FileSystemPort;
  readonly packagePath: string;
  readonly dbPath: string;
  readonly filesRoot: string;
  readonly snapshotDir: string;
  readonly now: () => Date;
  readonly prepareDatabase: (tempDbPath: string) => void;
  readonly onBeforeSnapshot?: () => void;
  readonly onBeforeReplace?: () => void;
  readonly logger: AppLogger;
  readonly requestId: string;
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

function restoreSidecar(fs: FileSystemPort, file: string, bytes: Uint8Array | null): void {
  if (bytes) {
    fs.writeBytes(file, bytes);
    return;
  }
  fs.remove(file);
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
  const unpacked = unpackZip(raw);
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
  const manifest = readManifest(decodeText(manifestBytes));
  if (!manifest.ok || manifest.value.kind !== "flowbook") {
    return fail(input, "manifest_rejected", "备份清单无法通过校验，现有账本没有改动。");
  }
  for (const rel of manifest.value.referencedAttachments) {
    if (!unpacked.value[rel]) {
      return fail(input, "missing_attachment", "备份里的票据不完整，现有账本没有改动。");
    }
  }
  const temp = joinPath(input.snapshotDir, "restore-tmp.db");
  input.fs.mkdir(input.snapshotDir);
  input.fs.writeBytes(temp, ledger);
  try {
    input.prepareDatabase(temp);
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
  const liveWal = input.fs.readBytes(`${input.dbPath}-wal`);
  const liveShm = input.fs.readBytes(`${input.dbPath}-shm`);
  input.fs.writeBytes(joinPath(input.snapshotDir, `before-restore-${restoreStamp(input.now())}.db`), live);
  pruneSnapshots(input.fs, input.snapshotDir);
  try {
    input.onBeforeReplace?.();
    input.fs.writeBytes(input.dbPath, ledger);
    removeSidecars(input.fs, input.dbPath);
    const preferences = unpacked.value["preferences.json"];
    if (preferences) {
      input.fs.writeBytes(joinPath(input.filesRoot, "preferences.json"), preferences);
    }
    for (const rel of manifest.value.referencedAttachments) {
      const bytes = unpacked.value[rel];
      if (!bytes) {
        throw new Error("票据在替换时消失。");
      }
      input.fs.writeBytes(joinPath(input.filesRoot, rel), bytes);
    }
  } catch (error) {
    input.fs.writeBytes(input.dbPath, live);
    restoreSidecar(input.fs, `${input.dbPath}-wal`, liveWal);
    restoreSidecar(input.fs, `${input.dbPath}-shm`, liveShm);
    const name = error instanceof Error ? error.name : "Error";
    backupFailed(input.logger, input.requestId, "flowbook", "replace_failed");
    return err(domainError(REASON.archiveRejected, `替换账本失败，已从安全快照回滚（${name}）。`));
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
