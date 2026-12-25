import type { LedgerStore } from "../ports/ledgerStore";
import { summarizeTaggedFlows, type CategorySpend } from "../personalPeriod";
import type { AccountSnapshot } from "../useCases/calculateAssets";
import type { Account, ActorContext } from "../../domain/ledgerTypes";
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
}

export interface DigestDetail {
  readonly expenseByCategory: readonly ExpenseCategoryFact[];
  readonly holdingsByCurrency: readonly HoldingFact[];
  readonly recentFlows: readonly RecentFlowFact[];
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
  const native = new Map<string, number>();
  const equated = new Map<string, number>();
  for (const snapshot of snapshots) {
    if (!snapshot.included) {
      continue;
    }
    const account = byId.get(snapshot.accountId);
    if (account === undefined) {
      continue;
    }
    native.set(account.currency, addMinor(native.get(account.currency) ?? 0, snapshot.nativeMinor));
    equated.set(account.currency, addMinor(equated.get(account.currency) ?? 0, snapshot.valuationBaseMinor));
  }
  const codes = [...native.keys()].sort((left, right) => {
    if (left === base) {
      return -1;
    }
    if (right === base) {
      return 1;
    }
    return left.localeCompare(right);
  });
  return codes.map((currency) => ({
    currency: currency as CurrencyCode,
    nativeMinor: native.get(currency) ?? 0,
    baseMinor: equated.get(currency) ?? 0,
  }));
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
      categoryId: entry.categoryId,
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
    const primary = lines.value.find((line) => line.direction === "debit") ?? lines.value[0];
    if (primary === undefined) {
      continue;
    }
    const account = store.getAccount(actor, primary.accountId);
    recentFlows.push({
      txDate: entry.txDate,
      entryKind: entry.entryKind,
      categoryName: categoryName(entry.categoryId ?? "", categoryNames),
      amountMinor: primary.amountMinor,
      currency: primary.currency,
      accountName: account.ok ? account.value.name : primary.accountId,
    });
  }
  return ok({
    expenseByCategory,
    holdingsByCurrency: holdingsOf(accounts, snapshots, base),
    recentFlows,
  });
}
