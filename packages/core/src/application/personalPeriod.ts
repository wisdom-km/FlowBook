import type { ApprovalStatus, CategoryKind, EntryKind } from "../domain/ledgerTypes";
import { addMinor, subtractMinor } from "../domain/money";

export type PersonalPeriodMode = "month" | "quarter" | "year" | "custom_month";

export interface PersonalPeriodSelection {
  readonly mode: PersonalPeriodMode;
  readonly year: number;
  readonly month: number;
  readonly quarter: number;
}

export interface PeriodFlow {
  readonly accrualPeriod: string;
  readonly entryKind: EntryKind;
  readonly approvalStatus: ApprovalStatus;
  readonly source: string | null;
  readonly categoryId: string | null;
  readonly categoryKind: CategoryKind | null;
  readonly debitBaseMinor: number;
}

export interface CategorySpend {
  readonly categoryId: string;
  readonly amountMinor: number;
  readonly shareBps: number;
  readonly percent: number;
}

export interface PersonalPeriodSummary {
  readonly expenseMinor: number;
  readonly netExpenseMinor: number;
  readonly incomeMinor: number;
  readonly categories: readonly CategorySpend[];
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function mod(value: number, base: number): number {
  return ((value % base) + base) % base;
}

export function selectionFor(today: string, mode: PersonalPeriodMode): PersonalPeriodSelection {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return { mode, year, month, quarter: Math.floor((month - 1) / 3) + 1 };
}

export function shiftPersonalPeriod(selection: PersonalPeriodSelection, delta: number): PersonalPeriodSelection {
  if (selection.mode === "year") {
    return { ...selection, year: selection.year + delta };
  }
  if (selection.mode === "quarter") {
    const index = selection.year * 4 + (selection.quarter - 1) + delta;
    const year = Math.floor(index / 4);
    const quarter = mod(index, 4) + 1;
    const month = (quarter - 1) * 3 + 1;
    return { ...selection, year, quarter, month };
  }
  const index = selection.year * 12 + (selection.month - 1) + delta;
  const year = Math.floor(index / 12);
  const month = mod(index, 12) + 1;
  return { ...selection, year, month, quarter: Math.floor((month - 1) / 3) + 1 };
}

export function accrualPeriodsOf(selection: PersonalPeriodSelection): readonly string[] {
  if (selection.mode === "year") {
    return Array.from({ length: 12 }, (_, index) => `${selection.year}-${pad(index + 1)}`);
  }
  if (selection.mode === "quarter") {
    const start = (selection.quarter - 1) * 3 + 1;
    return [0, 1, 2].map((offset) => `${selection.year}-${pad(start + offset)}`);
  }
  return [`${selection.year}-${pad(selection.month)}`];
}

export function personalPeriodTitle(selection: PersonalPeriodSelection): string {
  if (selection.mode === "year") {
    return `${selection.year}年`;
  }
  if (selection.mode === "quarter") {
    return `${selection.year}年 Q${selection.quarter}`;
  }
  return `${selection.year}年${selection.month}月`;
}

export function personalPeriodShortTitle(selection: PersonalPeriodSelection): string {
  if (selection.mode === "year") {
    return `${selection.year}年`;
  }
  if (selection.mode === "quarter") {
    return `Q${selection.quarter}`;
  }
  if (selection.mode === "custom_month") {
    return `${selection.year}年${selection.month}月`;
  }
  return `${selection.month}月`;
}

function flowClass(flow: PeriodFlow): "expense" | "income" | "refund" | "ignore" {
  if (flow.approvalStatus === "voided" || flow.entryKind === "void" || flow.source === "bad_debt") {
    return "ignore";
  }
  if (flow.entryKind === "refund") {
    return "refund";
  }
  if (flow.entryKind === "reconcile" || flow.entryKind === "transfer" || flow.entryKind === "lending" || flow.entryKind === "borrowing") {
    return "ignore";
  }
  if (flow.categoryKind === "expense") {
    return "expense";
  }
  if (flow.categoryKind === "income") {
    return "income";
  }
  return "ignore";
}

function share(amountMinor: number, totalMinor: number): { readonly shareBps: number; readonly percent: number } {
  if (amountMinor <= 0 || totalMinor <= 0) {
    return { shareBps: 0, percent: 0 };
  }
  const amount = BigInt(amountMinor);
  const total = BigInt(totalMinor);
  return {
    shareBps: Number((amount * 10000n + total / 2n) / total),
    percent: Number((amount * 100n + total / 2n) / total),
  };
}

export function summarizeTaggedFlows(flows: readonly PeriodFlow[]): PersonalPeriodSummary {
  let expenseMinor = 0;
  let incomeMinor = 0;
  let refundMinor = 0;
  const buckets = new Map<string, number>();
  for (const flow of flows) {
    const kind = flowClass(flow);
    if (kind === "ignore") {
      continue;
    }
    const categoryId = flow.categoryId ?? "";
    if (kind === "expense") {
      expenseMinor = addMinor(expenseMinor, flow.debitBaseMinor);
      buckets.set(categoryId, addMinor(buckets.get(categoryId) ?? 0, flow.debitBaseMinor));
    } else if (kind === "income") {
      incomeMinor = addMinor(incomeMinor, flow.debitBaseMinor);
    } else {
      refundMinor = addMinor(refundMinor, flow.debitBaseMinor);
      buckets.set(categoryId, subtractMinor(buckets.get(categoryId) ?? 0, flow.debitBaseMinor));
    }
  }
  const positive = [...buckets.entries()]
    .filter(([, amount]) => amount > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
  let basis = 0;
  for (const [, amount] of positive) {
    basis = addMinor(basis, amount);
  }
  return {
    expenseMinor,
    incomeMinor,
    netExpenseMinor: subtractMinor(expenseMinor, refundMinor),
    categories: positive.map(([categoryId, amountMinor]) => {
      const ratio = share(amountMinor, basis);
      return { categoryId, amountMinor, shareBps: ratio.shareBps, percent: ratio.percent };
    }),
  };
}

export function summarizePersonalPeriod(flows: readonly PeriodFlow[], selection: PersonalPeriodSelection): PersonalPeriodSummary {
  const allowed = new Set(accrualPeriodsOf(selection));
  return summarizeTaggedFlows(flows.filter((flow) => allowed.has(flow.accrualPeriod)));
}
