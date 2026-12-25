import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import type { LedgerStore } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { historicalBase, nativeBalance, valuationBase } from "../../domain/accountBalance";
import type { CnyPerUnitE6 } from "../../domain/currency";
import type { ActorContext, ApprovalStatus, CategoryKind, EntryKind, JournalLine } from "../../domain/ledgerTypes";
import { addMinor, subtractMinor } from "../../domain/money";
import { ok, type DomainError, type Result } from "../../domain/result";

export interface AccountSnapshot {
  readonly accountId: string;
  readonly nativeMinor: number;
  readonly valuationBaseMinor: number;
  readonly historicalBaseMinor: number;
  readonly included: boolean;
}

export interface AssetLayers {
  readonly liquidMinor: number;
  readonly valuationMinor: number;
  readonly receivableMinor: number;
  readonly liabilityMinor: number;
  readonly netWorthMinor: number;
  readonly accounts: readonly AccountSnapshot[];
}

export interface ActivityReport {
  readonly expenseMinor: number;
  readonly incomeMinor: number;
  readonly netExpenseMinor: number;
}

interface ClassifiedEntry {
  readonly approvalStatus: ApprovalStatus;
  readonly entryKind: EntryKind;
  readonly source: string | null;
  readonly categoryKind: CategoryKind | null;
}

function classify(entry: ClassifiedEntry): "expense" | "income" | "refund" | "ignore" {
  if (entry.approvalStatus === "voided" || entry.entryKind === "void" || entry.source === "bad_debt") {
    return "ignore";
  }
  if (entry.entryKind === "refund") {
    return "refund";
  }
  if (
    entry.entryKind === "reconcile" ||
    entry.entryKind === "transfer" ||
    entry.entryKind === "lending" ||
    entry.entryKind === "borrowing"
  ) {
    return "ignore";
  }
  if (entry.categoryKind === "expense") {
    return "expense";
  }
  if (entry.categoryKind === "income") {
    return "income";
  }
  return "ignore";
}

function debitBase(entryId: string, lines: readonly JournalLine[]): number {
  let total = 0;
  for (const line of lines) {
    if (line.entryId === entryId && line.direction === "debit") {
      total = addMinor(total, line.baseAmountMinor);
    }
  }
  return total;
}

export function calculateAssets(
  store: LedgerStore,
  actor: ActorContext,
  workspaceId: string,
  liveRates?: CnyPerUnitE6,
): Result<AssetLayers, DomainError> {
  const workspace = store.getWorkspace(actor, workspaceId);
  if (!workspace.ok) {
    return workspace;
  }
  const accounts = store.listAccounts(actor, workspaceId);
  if (!accounts.ok) {
    return accounts;
  }
  let liquidMinor = 0;
  let valuationMinor = 0;
  let receivableMinor = 0;
  let liabilityMinor = 0;
  const snapshots: AccountSnapshot[] = [];
  for (const account of accounts.value) {
    const lines = store.listAccountLines(actor, account.id);
    if (!lines.ok) {
      return lines;
    }
    const nativeMinor = nativeBalance(account, lines.value);
    const valuation = valuationBase(account, lines.value, workspace.value.baseCurrency, liveRates);
    const historical = historicalBase(account, lines.value, workspace.value.baseCurrency);
    snapshots.push({
      accountId: account.id,
      nativeMinor,
      valuationBaseMinor: valuation,
      historicalBaseMinor: historical,
      included: account.includeInNetWorth,
    });
    if (!account.includeInNetWorth) {
      continue;
    }
    if (account.groupKind === "liquid") {
      liquidMinor = addMinor(liquidMinor, valuation);
    } else if (account.groupKind === "valuation") {
      valuationMinor = addMinor(valuationMinor, valuation);
    } else if (account.groupKind === "receivable") {
      receivableMinor = addMinor(receivableMinor, valuation);
    } else {
      liabilityMinor = addMinor(liabilityMinor, valuation);
    }
  }
  const netWorthMinor = subtractMinor(addMinor(addMinor(liquidMinor, valuationMinor), receivableMinor), liabilityMinor);
  return ok({ liquidMinor, valuationMinor, receivableMinor, liabilityMinor, netWorthMinor, accounts: snapshots });
}

export function calculateHistoricalActivity(
  store: LedgerStore,
  actor: ActorContext,
  workspaceId: string,
  accrualPeriod?: string,
): Result<ActivityReport, DomainError> {
  const entries = store.listEntries(actor, workspaceId);
  if (!entries.ok) {
    return entries;
  }
  let expenseMinor = 0;
  let incomeMinor = 0;
  let refundMinor = 0;
  for (const entry of entries.value) {
    if (accrualPeriod !== undefined && entry.accrualPeriod !== accrualPeriod) {
      continue;
    }
    const kind = classify(entry);
    if (kind === "ignore") {
      continue;
    }
    const lines = store.listEntryLines(actor, entry.id);
    if (!lines.ok) {
      return lines;
    }
    const magnitude = debitBase(entry.id, lines.value);
    if (kind === "expense") {
      expenseMinor = addMinor(expenseMinor, magnitude);
    } else if (kind === "income") {
      incomeMinor = addMinor(incomeMinor, magnitude);
    } else {
      refundMinor = addMinor(refundMinor, magnitude);
    }
  }
  return ok({ expenseMinor, incomeMinor, netExpenseMinor: subtractMinor(expenseMinor, refundMinor) });
}

export interface DayFlowEntry extends ClassifiedEntry {
  readonly txDate: string;
  readonly debitBaseMinor: number;
}

export interface DayFlowTotals {
  readonly expenseMinor: number;
  readonly incomeMinor: number;
}

export function entryDebitBase(lines: readonly JournalLine[]): number {
  let total = 0;
  for (const line of lines) {
    if (line.direction === "debit") {
      total = addMinor(total, line.baseAmountMinor);
    }
  }
  return total;
}

export function summarizeDayFlow(entries: readonly DayFlowEntry[], date: string): DayFlowTotals {
  let expenseMinor = 0;
  let incomeMinor = 0;
  for (const entry of entries) {
    if (entry.txDate !== date) {
      continue;
    }
    const kind = classify(entry);
    if (kind === "expense") {
      expenseMinor = addMinor(expenseMinor, entry.debitBaseMinor);
    } else if (kind === "income") {
      incomeMinor = addMinor(incomeMinor, entry.debitBaseMinor);
    } else if (kind === "refund") {
      expenseMinor = subtractMinor(expenseMinor, entry.debitBaseMinor);
    }
  }
  return { expenseMinor, incomeMinor };
}

export function setIncludeInNetWorth(
  store: LedgerStore,
  ctx: CommandContext,
  accountId: string,
  includeInNetWorth: boolean,
): Result<{ readonly includeInNetWorth: boolean }, DomainError> {
  return runCommand(store, ctx, "settings", (tx) => {
    const account = tx.getAccount(ctx.actor, accountId);
    if (!account.ok) {
      return account;
    }
    tx.updateAccount({ ...account.value, includeInNetWorth });
    return ok({ includeInNetWorth });
  }, (value) => {
    ctx.logger.info("settings_saved", ctx.requestId, LEDGER_MODULE, { include_in_net_worth: value.includeInNetWorth });
  });
}


