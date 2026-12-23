import type { CommandContext } from "../commandContext";
import { postJournalEntry } from "../postJournalEntry";
import type { LedgerStore } from "../ports/ledgerStore";
import {
  parseBillCsv,
  parseBillRows,
  summarizeBills,
  type BillLine,
  type BillParseOptions,
  type BillPreview,
} from "../../domain/billImport";
import type { DraftLine } from "../../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";

export interface SnapshotPort {
  createSnapshot(label: "before-import"): Result<string, DomainError>;
}

export interface BillImportAccounts {
  readonly workspaceId: string;
  readonly fundingAccountId: string;
  readonly expenseAccountId: string;
  readonly incomeAccountId: string;
  readonly transferAccountId: string;
}

export interface BillImportInput extends BillParseOptions {
  readonly csvText?: string;
  readonly rows?: readonly (readonly string[])[];
  readonly accounts: BillImportAccounts;
  readonly snapshots: SnapshotPort;
}

const IMPORT_MODULE = "core.import";

function requireRequest(ctx: CommandContext): Result<void, DomainError> {
  if (ctx.requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "导入必须带 request_id。见 ARCHITECTURE.md 第 11 节。"));
  }
  return ok(undefined);
}

function linesOf(input: BillImportInput, existing: readonly string[]): BillLine[] {
  const options = {
    merchantOverrides: input.merchantOverrides,
    categories: input.categories,
    existingFingerprints: existing,
  };
  if (input.rows) {
    return parseBillRows(input.rows, options);
  }
  return parseBillCsv(input.csvText ?? "", options);
}

export function previewBillImport(input: BillImportInput, existingFingerprints: readonly string[] = []): BillPreview {
  return summarizeBills(linesOf(input, existingFingerprints));
}

function pair(line: BillLine, accounts: BillImportAccounts): { debit: string; credit: string } {
  if (line.entryKind === "transfer") {
    return line.direction === "in"
      ? { debit: accounts.fundingAccountId, credit: accounts.transferAccountId }
      : { debit: accounts.transferAccountId, credit: accounts.fundingAccountId };
  }
  return line.direction === "in"
    ? { debit: accounts.fundingAccountId, credit: accounts.incomeAccountId }
    : { debit: accounts.expenseAccountId, credit: accounts.fundingAccountId };
}

function draftLine(id: string, accountId: string, direction: "debit" | "credit", amountMinor: number): DraftLine {
  return {
    id,
    accountId,
    direction,
    amountMinor,
    currency: "CNY",
    exchangeRateE6: 1_000_000,
    baseAmountMinor: amountMinor,
    taxRateBps: null,
    taxAmountMinor: null,
  };
}

function entryId(fingerprint: string, index: number): string {
  const cleaned = fingerprint.replace(/[^A-Za-z0-9:_-]/g, "_");
  return `bill-${index}-${cleaned}`.slice(0, 96);
}

function reportFailure(ctx: CommandContext, cause: string): void {
  ctx.logger.error("bill_import_failed", ctx.requestId, IMPORT_MODULE, { cause });
}

export function commitBillImport(
  store: LedgerStore,
  ctx: CommandContext,
  input: BillImportInput,
): Result<BillPreview, DomainError> {
  const request = requireRequest(ctx);
  if (!request.ok) {
    return request;
  }
  const snapshot = input.snapshots.createSnapshot("before-import");
  if (!snapshot.ok) {
    reportFailure(ctx, "snapshot_failed");
    return err(domainError(REASON.snapshotFailed, "导入前快照失败，已中止，没有写入分录。"));
  }
  const known = store.listEntries(ctx.actor, input.accounts.workspaceId);
  if (!known.ok) {
    reportFailure(ctx, known.error.reasonCode);
    return known;
  }
  const existing = known.value.flatMap((entry) => (entry.importFingerprint ? [entry.importFingerprint] : []));
  const preview = summarizeBills(linesOf(input, existing));
  const ready = preview.lines.filter((line) => line.status === "ready");
  if (ready.length === 0) {
    ctx.logger.info("bill_import_done", ctx.requestId, IMPORT_MODULE, {
      added: preview.added,
      transfer: preview.transfer,
      skipped: preview.skipped,
    });
    return ok(preview);
  }
  const written = store.runInTransaction((tx) => {
    let index = 0;
    for (const line of ready) {
      const id = entryId(line.fingerprint, index);
      index += 1;
      const sides = pair(line, input.accounts);
      const posted = postJournalEntry(tx, ctx, {
        id,
        workspaceId: input.accounts.workspaceId,
        entryKind: line.entryKind,
        txDate: line.txDate,
        accrualPeriod: line.txDate.slice(0, 7),
        description: line.title.length > 0 ? line.title : "账单",
        categoryId: line.categoryId,
        categoryKind: line.entryKind === "transfer" ? null : line.direction === "in" ? "income" : "expense",
        source: line.source,
        linkedEntryId: null,
        parentEntryId: null,
        importFingerprint: line.fingerprint,
        approvalStatus: "posted",
        lines: [
          draftLine(`${id}-d`, sides.debit, "debit", line.amountMinor),
          draftLine(`${id}-c`, sides.credit, "credit", line.amountMinor),
        ],
      });
      if (!posted.ok) {
        return posted;
      }
    }
    return ok(preview);
  });
  if (!written.ok) {
    reportFailure(ctx, written.error.reasonCode);
    return written;
  }
  ctx.logger.info("bill_import_done", ctx.requestId, IMPORT_MODULE, {
    added: preview.added,
    transfer: preview.transfer,
    skipped: preview.skipped,
  });
  return written;
}
