import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import type { AccountActivityTotals, LedgerReader, LedgerStore } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { historicalBase, nativeBalance, signedMinor } from "../../domain/accountBalance";
import { convertMinor, crossRateE6, type CnyPerUnitE6 } from "../../domain/currency";
import type { Account, ActorContext, ApprovalStatus, CategoryKind, EntryKind, JournalLine, Workspace } from "../../domain/ledgerTypes";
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

export interface AssetAccountBalance {
  readonly account: Account;
  readonly nativeMinor: number;
  readonly historicalBaseMinor: number;
}

export interface AssetBalances {
  readonly workspace: Workspace;
  readonly balances: readonly AssetAccountBalance[];
}

function foldedBalance(account: Account, initial: number, debits: number, credits: number): number | null {
  const debit = signedMinor(account.groupKind, "debit", debits);
  const credit = signedMinor(account.groupKind, "credit", credits);
  // Prove both extrema are safe, regardless of the original entry order.
  if (!Number.isSafeInteger(initial + debit) || !Number.isSafeInteger(initial + credit)) return null;
  return addMinor(addMinor(initial, debit), credit);
}

function fromTotals(account: Account, base: Workspace["baseCurrency"], totals: AccountActivityTotals): AssetAccountBalance | null {
  const initialBase = convertMinor(account.openingBalanceMinor, account.openingRateE6, account.currency, base);
  const nativeMinor = foldedBalance(account, account.openingBalanceMinor, totals.debitMinor, totals.creditMinor);
  const historicalBaseMinor = foldedBalance(account, initialBase, totals.debitBaseMinor, totals.creditBaseMinor);
  return nativeMinor === null || historicalBaseMinor === null ? null : { account, nativeMinor, historicalBaseMinor };
}

export function readAssetBalances(store: LedgerReader, actor: ActorContext, workspaceId: string): Result<AssetBalances, DomainError> {
  const workspace = store.getWorkspace(actor, workspaceId);
  if (!workspace.ok) return workspace;
  const accounts = store.listAccounts(actor, workspaceId);
  if (!accounts.ok) return accounts;
  const activity = store.listAccountActivityTotals?.(actor, workspaceId);
  if (activity && !activity.ok) return activity;
  const totals = new Map(activity?.value?.map(row => [row.accountId, row]));
  const balances: AssetAccountBalance[] = [];
  for (const account of accounts.value) {
    const row = totals.get(account.id);
    const folded = row ? fromTotals(account, workspace.value.baseCurrency, row) : null;
    if (folded) {
      balances.push(folded);
      continue;
    }
    const lines = store.listAccountLines(actor, account.id);
    if (!lines.ok) return lines;
    balances.push({ account, nativeMinor: nativeBalance(account, lines.value),
      historicalBaseMinor: historicalBase(account, lines.value, workspace.value.baseCurrency) });
  }
  return ok({ workspace: workspace.value, balances });
}

export function valueAssetBalances(input: AssetBalances, liveRates?: CnyPerUnitE6): AssetLayers {
  let liquidMinor = 0;
  let valuationMinor = 0;
  let receivableMinor = 0;
  let liabilityMinor = 0;
  const snapshots: AccountSnapshot[] = [];
  for (const { account, nativeMinor, historicalBaseMinor } of input.balances) {
    const base = input.workspace.baseCurrency;
    const rate = crossRateE6(account.currency, base, liveRates);
    const valuation = convertMinor(nativeMinor, rate, account.currency, base);
    snapshots.push({
      accountId: account.id,
      nativeMinor,
      valuationBaseMinor: valuation,
      historicalBaseMinor,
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
  return { liquidMinor, valuationMinor, receivableMinor, liabilityMinor, netWorthMinor, accounts: snapshots };
}

export function calculateAssets(store: LedgerStore, actor: ActorContext, workspaceId: string, liveRates?: CnyPerUnitE6): Result<AssetLayers, DomainError> {
  const balances = readAssetBalances(store, actor, workspaceId);
  return balances.ok ? ok(valueAssetBalances(balances.value, liveRates)) : balances;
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


