import type { LedgerStore } from "../ports/ledgerStore";
import { summarizeTaggedFlows, type CategorySpend } from "../personalPeriod";
import type { AccountSnapshot } from "../useCases/calculateAssets";
import { summarizeCurrencyHoldings } from "../../domain/currencyHoldings";
import type { Account, ActorContext, JournalEntry, JournalLine } from "../../domain/ledgerTypes";
import { addMinor, type CurrencyCode } from "../../domain/money";
import { err, ok, type DomainError, type Result } from "../../domain/result";

export interface ExpenseCategoryFact {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly amountMinor: number;
}

export interface HoldingFact {
  readonly currency: CurrencyCode;
  readonly nativeMinor: number;
  readonly baseMinor: number;
}

export interface RecentFlowFact {
  readonly txDate: string;
  readonly entryKind: string;
  readonly categoryName: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly accountName: string;
  readonly description: string;
}

export interface DigestDetail {
  readonly expenseByCategory: readonly ExpenseCategoryFact[];
  readonly holdingsByCurrency: readonly HoldingFact[];
  readonly recentFlows: readonly RecentFlowFact[];
}

const TRANSITION_NAMES = ["校准调整", "日常支出", "日常收入"] as const;

export function categoryIdForEntry(
  entry: Pick<JournalEntry, "entryKind" | "categoryId" | "parentEntryId" | "workspaceId">,
  entries: readonly Pick<JournalEntry, "id" | "workspaceId" | "categoryId">[],
): string | null {
  if (entry.entryKind === "refund" && entry.parentEntryId !== null) {
    const parent = entries.find((item) => item.id === entry.parentEntryId && item.workspaceId === entry.workspaceId);
    if (parent !== undefined && parent.categoryId !== null && parent.categoryId.length > 0) {
      return parent.categoryId;
    }
  }
  return entry.categoryId;
}

function categoryName(categoryId: string, names: Readonly<Record<string, string>> | undefined): string {
  if (categoryId.length === 0) {
    return "未分类";
  }
  return names?.[categoryId] ?? categoryId;
}

function holdingsOf(
  accounts: readonly Account[],
  snapshots: readonly AccountSnapshot[],
  base: CurrencyCode,
): readonly HoldingFact[] {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const rows = snapshots.flatMap((snapshot) => {
    const account = byId.get(snapshot.accountId);
    if (account === undefined) {
      return [];
    }
    return [{
      currency: account.currency,
      nativeMinor: snapshot.nativeMinor,
      baseEquivalentMinor: snapshot.valuationBaseMinor,
      included: snapshot.included,
      groupKind: account.groupKind,
    }];
  });
  return summarizeCurrencyHoldings(rows, base).map((row) => ({
    currency: row.currency,
    nativeMinor: row.nativeMinor,
    baseMinor: row.baseEquivalentMinor,
  }));
}

function hiddenTransition(account: Account): boolean {
  return !account.includeInNetWorth && TRANSITION_NAMES.some((name) => name === account.name);
}

function displayLine(lines: readonly JournalLine[], byId: ReadonlyMap<string, Account>): JournalLine | undefined {
  const real = lines.find((line) => {
    const account = byId.get(line.accountId);
    return account !== undefined && account.includeInNetWorth && !hiddenTransition(account);
  });
  if (real !== undefined) {
    return real;
  }
  const visible = lines.find((line) => {
    const account = byId.get(line.accountId);
    return account !== undefined && !hiddenTransition(account);
  });
  if (visible !== undefined) {
    return visible;
  }
  return lines.find((line) => line.direction === "credit") ?? lines[0];
}

export function readDigestDetail(
  store: LedgerStore,
  actor: ActorContext,
  workspaceId: string,
  accrualPeriod: string | undefined,
  categoryNames: Readonly<Record<string, string>> | undefined,
  base: CurrencyCode,
  accounts: readonly Account[],
  snapshots: readonly AccountSnapshot[],
): Result<DigestDetail, DomainError> {
  const entries = store.listEntries(actor, workspaceId);
  if (!entries.ok) {
    return entries;
  }
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const flows = [];
  for (const entry of entries.value) {
    const lines = store.listEntryLines(actor, entry.id);
    if (!lines.ok) {
      return err(lines.error);
    }
    let debitBaseMinor = 0;
    for (const line of lines.value) {
      if (line.direction === "debit") {
        debitBaseMinor = addMinor(debitBaseMinor, line.baseAmountMinor);
      }
    }
    flows.push({
      accrualPeriod: entry.accrualPeriod,
      entryKind: entry.entryKind,
      approvalStatus: entry.approvalStatus,
      source: entry.source,
      categoryId: categoryIdForEntry(entry, entries.value),
      categoryKind: entry.categoryKind,
      debitBaseMinor,
    });
  }
  const periodFlows = accrualPeriod === undefined ? flows : flows.filter((flow) => flow.accrualPeriod === accrualPeriod);
  const summary = summarizeTaggedFlows(periodFlows);
  const expenseByCategory = summary.categories.map((row: CategorySpend) => ({
    categoryId: row.categoryId,
    categoryName: categoryName(row.categoryId, categoryNames),
    amountMinor: row.amountMinor,
  }));
  const ranked = entries.value
    .filter((entry) => entry.entryKind !== "void" && entry.approvalStatus !== "voided")
    .sort((left, right) => (left.txDate === right.txDate ? right.id.localeCompare(left.id) : right.txDate.localeCompare(left.txDate)))
    .slice(0, 15);
  const recentFlows: RecentFlowFact[] = [];
  for (const entry of ranked) {
    const lines = store.listEntryLines(actor, entry.id);
    if (!lines.ok) {
      return err(lines.error);
    }
    const primary = displayLine(lines.value, byId);
    if (primary === undefined) {
      continue;
    }
    const account = byId.get(primary.accountId);
    recentFlows.push({
      txDate: entry.txDate,
      entryKind: entry.entryKind,
      categoryName: categoryName(categoryIdForEntry(entry, entries.value) ?? "", categoryNames),
      amountMinor: primary.amountMinor,
      currency: primary.currency,
      accountName: account?.name ?? primary.accountId,
      description: entry.description,
    });
  }
  return ok({
    expenseByCategory,
    holdingsByCurrency: holdingsOf(accounts, snapshots, base),
    recentFlows,
  });
}
