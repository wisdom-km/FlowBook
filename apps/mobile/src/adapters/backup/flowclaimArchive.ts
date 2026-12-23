import {
  REASON,
  domainError,
  err,
  isForbiddenArchivePath,
  isSafeRelativePath,
  ok,
  postJournalEntry,
  readFlowclaimBills,
  readManifest,
  type CommandContext,
  type DomainError,
  type FlowclaimBill,
  type LedgerStore,
  type Result,
} from "@flowbook/core";
import type { FileSystemPort } from "../storage/fileSystemPort";
import { joinPath } from "../storage/pathJoin";
import { withBackupLock } from "./backupLock";
import { backupExported, backupFailed, backupRestored } from "./backupLog";
import { decodeText, encodeText, packZip, unpackZip } from "./zipArchive";

export interface FlowclaimExportInput {
  readonly fs: FileSystemPort;
  readonly filesRoot: string;
  readonly bills: readonly FlowclaimBill[];
  readonly nowIso: string;
  readonly requestId: string;
  readonly logger: CommandContext["logger"];
}

export interface FlowclaimImportInput {
  readonly store: LedgerStore;
  readonly ctx: CommandContext;
  readonly fs: FileSystemPort;
  readonly packageBytes: Uint8Array;
  readonly filesRoot: string;
  readonly workspaceId: string;
}

function attachmentPaths(bills: readonly FlowclaimBill[]): Result<readonly string[], DomainError> {
  const paths: string[] = [];
  for (const bill of bills) {
    for (const rel of bill.attachmentRelPaths) {
      if (!isSafeRelativePath(rel) || isForbiddenArchivePath(rel)) {
        return err(domainError(REASON.archiveRejected, "报销附件路径不安全。"));
      }
      if (!paths.includes(rel)) {
        paths.push(rel);
      }
    }
  }
  return ok(paths);
}

function exportBody(input: FlowclaimExportInput): Result<Uint8Array, DomainError> {
  const paths = attachmentPaths(input.bills);
  if (!paths.ok) {
    backupFailed(input.logger, input.requestId, "flowclaim", "unsafe_path");
    return paths;
  }
  const files: Record<string, Uint8Array> = {};
  for (const rel of paths.value) {
    const bytes = input.fs.readBytes(joinPath(input.filesRoot, rel));
    if (!bytes) {
      backupFailed(input.logger, input.requestId, "flowclaim", "missing_attachment");
      return err(domainError(REASON.archiveRejected, "报销附件缺失，已中止导出。"));
    }
    files[rel] = bytes;
  }
  const entries = input.bills.length;
  files["claims.json"] = encodeText(JSON.stringify({ bills: input.bills }));
  files["manifest.json"] = encodeText(JSON.stringify({
    kind: "flowclaim",
    schemaVersion: 1,
    exportedAt: input.nowIso,
    entriesCount: entries,
    referencedAttachments: paths.value,
  }));
  backupExported(input.logger, input.requestId, "flowclaim", entries);
  return ok(packZip(files));
}

export function exportFlowclaim(input: FlowclaimExportInput): Result<Uint8Array, DomainError> {
  if (input.requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "导出报销包必须带 request_id。"));
  }
  try {
    return withBackupLock(() => exportBody(input));
  } catch (error) {
    backupFailed(input.logger, input.requestId, "flowclaim", "archive_rejected");
    const name = error instanceof Error ? error.name : "Error";
    return err(domainError(REASON.archiveRejected, `导出报销包失败（${name}）。`));
  }
}

function importBody(input: FlowclaimImportInput): Result<number, DomainError> {
  const unpacked = unpackZip(input.packageBytes);
  if (!unpacked.ok) {
    const cause = unpacked.error.message.includes("魔数") ? "not_zip" : "corrupt_zip";
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", cause);
    return unpacked;
  }
  for (const name of Object.keys(unpacked.value)) {
    if (!isSafeRelativePath(name) || isForbiddenArchivePath(name)) {
      backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "unsafe_path");
      return err(domainError(REASON.archiveRejected, "报销包包含不安全的路径，没有入账。"));
    }
  }
  const manifestBytes = unpacked.value["manifest.json"];
  const claimBytes = unpacked.value["claims.json"];
  if (!manifestBytes || !claimBytes) {
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "manifest_rejected");
    return err(domainError(REASON.archiveRejected, "报销包缺少清单或单据。"));
  }
  const manifest = readManifest(decodeText(manifestBytes));
  if (!manifest.ok || manifest.value.kind !== "flowclaim") {
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "manifest_rejected");
    return err(domainError(REASON.archiveRejected, "这不是员工报销包。"));
  }
  const bills = readFlowclaimBills(decodeText(claimBytes));
  if (!bills.ok) {
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "manifest_rejected");
    return bills;
  }
  for (const bill of bills.value) {
    if (bill.currency !== "CNY" || !/^\d{4}-\d{2}-\d{2}$/.test(bill.txDate)) {
      backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "currency_rejected");
      return err(domainError(REASON.archiveRejected, "报销单据缺少锁定汇率，当前只入账 CNY。"));
    }
    for (const rel of bill.attachmentRelPaths) {
      if (!unpacked.value[rel]) {
        backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "missing_attachment");
        return err(domainError(REASON.archiveRejected, "报销附件不在包内，没有入账。"));
      }
    }
  }
  const workspace = input.store.getWorkspace(input.ctx.actor, input.workspaceId);
  if (!workspace.ok) {
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", workspace.error.reasonCode);
    return workspace;
  }
  if (workspace.value.type !== "company") {
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "workspace_not_company");
    return err(domainError(REASON.archiveRejected, "报销只能导入公司账本，个人账本没有写入。"));
  }
  for (const rel of manifest.value.referencedAttachments) {
    if (!unpacked.value[rel]) {
      backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "missing_attachment");
      return err(domainError(REASON.archiveRejected, "报销附件不在包内，没有入账。"));
    }
  }
  const written = input.store.runInTransaction((tx) => {
    for (const bill of bills.value) {
      const posted = postJournalEntry(tx, input.ctx, {
        id: bill.id,
        workspaceId: input.workspaceId,
        entryKind: "standard",
        txDate: bill.txDate,
        accrualPeriod: bill.txDate.slice(0, 7),
        description: bill.description,
        categoryId: null,
        categoryKind: "expense",
        source: "flowclaim",
        linkedEntryId: null,
        parentEntryId: null,
        approvalStatus: "pending",
        lines: [
          {
            id: `${bill.id}-d`,
            accountId: bill.debitAccountId,
            direction: "debit",
            amountMinor: bill.amountMinor,
            currency: "CNY",
            exchangeRateE6: 1_000_000,
            baseAmountMinor: bill.amountMinor,
            taxRateBps: null,
            taxAmountMinor: null,
          },
          {
            id: `${bill.id}-c`,
            accountId: bill.creditAccountId,
            direction: "credit",
            amountMinor: bill.amountMinor,
            currency: "CNY",
            exchangeRateE6: 1_000_000,
            baseAmountMinor: bill.amountMinor,
            taxRateBps: null,
            taxAmountMinor: null,
          },
        ],
      });
      if (!posted.ok) {
        return posted;
      }
    }
    return ok(bills.value.length);
  });
  if (!written.ok) {
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", written.error.reasonCode);
    return written;
  }
  for (const rel of manifest.value.referencedAttachments) {
    const bytes = unpacked.value[rel];
    if (!bytes) {
      backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "missing_attachment");
      return err(domainError(REASON.archiveRejected, "报销附件在写入时缺失。"));
    }
    input.fs.writeBytes(joinPath(input.filesRoot, rel), bytes);
  }
  backupRestored(input.ctx.logger, input.ctx.requestId, "flowclaim", written.value);
  return ok(written.value);
}

export function importFlowclaim(input: FlowclaimImportInput): Result<number, DomainError> {
  if (input.ctx.requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "导入报销包必须带 request_id。"));
  }
  try {
    return withBackupLock(() => importBody(input));
  } catch (error) {
    backupFailed(input.ctx.logger, input.ctx.requestId, "flowclaim", "archive_rejected");
    const name = error instanceof Error ? error.name : "Error";
    return err(domainError(REASON.archiveRejected, `导入报销包失败（${name}）。`));
  }
}
