import type { AppLogger } from "@flowbook/core";

export const BACKUP_MODULE = "mobile.backup";

export type BackupKind = "flowbook" | "flowclaim" | "accountant_pack";

export function backupFailed(logger: AppLogger, requestId: string, kind: BackupKind, cause: string): void {
  logger.error("backup_failed", requestId, BACKUP_MODULE, { kind, cause });
}

export function backupExported(logger: AppLogger, requestId: string, kind: BackupKind, entries: number): void {
  logger.info("backup_exported", requestId, BACKUP_MODULE, { kind, entries });
}

export function backupRestored(logger: AppLogger, requestId: string, kind: "flowbook" | "flowclaim", entries: number): void {
  logger.info("backup_restored", requestId, BACKUP_MODULE, { kind, entries });
}
