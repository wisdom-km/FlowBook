import type { ApprovalStatus, CategoryKind, EntryKind } from "../domain/ledgerTypes";
import { addMinor, subtractMinor } from "../domain/money";

export type PersonalPeriodMode = "month" | "quarter" | "year" | "custom_month" | "custom_range";

export interface PersonalPeriodSelection {
  readonly mode: PersonalPeriodMode;
  readonly year: number;
  readonly month: number;
  readonly quarter: number;
  readonly startDate?: string;
  readonly endDate?: string;
}

export interface PeriodFlow {
  readonly accrualPeriod: string;
  readonly txDate?: string;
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

export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

function readDate(value: string): { readonly year: number; readonly month: number; readonly day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return { year, month, day };
}

export function tryNormalizeCustomRange(startDate: string, endDate: string): { readonly startDate: string; readonly endDate: string } | null {
  if (readDate(startDate) === null || readDate(endDate) === null) {
    return null;
  }
  if (startDate > endDate) {
    return { startDate: endDate, endDate: startDate };
  }
  return { startDate, endDate };
}

export function normalizeCustomRange(startDate: string, endDate: string): { readonly startDate: string; readonly endDate: string } {
  const range = tryNormalizeCustomRange(startDate, endDate);
  if (range === null) {
    throw new Error("invalid date range");
  }
  return range;
}

export type QuickRangePreset = "1m" | "3m" | "6m" | "1y";

const QUICK_MONTHS: Record<QuickRangePreset, number> = {
  "1m": 1,
  "3m": 3,
  "6m": 6,
  "1y": 12,
};

export function quickRangeSelection(today: string, preset: QuickRangePreset): PersonalPeriodSelection {
  const parsed = readDate(today) ?? { year: 2026, month: 1, day: 1 };
  const index = parsed.year * 12 + (parsed.month - 1) - QUICK_MONTHS[preset];
  const year = Math.floor(index / 12);
  const month = mod(index, 12) + 1;
  const day = Math.min(parsed.day, daysInMonth(year, month));
  return {
    mode: "custom_range",
    year,
    month,
    quarter: Math.floor((month - 1) / 3) + 1,
    startDate: `${year}-${pad(month)}-${pad(day)}`,
    endDate: `${parsed.year}-${pad(parsed.month)}-${pad(parsed.day)}`,
  };
}

export function periodDateRange(selection: PersonalPeriodSelection): { readonly startDate: string; readonly endDate: string } {
  if (selection.startDate !== undefined && selection.endDate !== undefined) {
    return { startDate: selection.startDate, endDate: selection.endDate };
  }
  if (selection.mode === "year") {
    const range = monthRangeSelection(selection.year, 1, selection.year, 12);
    return { startDate: range.startDate ?? `${selection.year}-01-01`, endDate: range.endDate ?? `${selection.year}-12-31` };
  }
  if (selection.mode === "quarter") {
    const startMonth = (selection.quarter - 1) * 3 + 1;
    const range = monthRangeSelection(selection.year, startMonth, selection.year, startMonth + 2);
    return { startDate: range.startDate ?? `${selection.year}-01-01`, endDate: range.endDate ?? `${selection.year}-03-31` };
  }
  const range = monthRangeSelection(selection.year, selection.month, selection.year, selection.month);
  return { startDate: range.startDate ?? `${selection.year}-01-01`, endDate: range.endDate ?? `${selection.year}-01-31` };
}

export function monthRangeSelection(startYear: number, startMonth: number, endYear: number, endMonth: number): PersonalPeriodSelection {
  let fromYear = startYear;
  let fromMonth = startMonth;
  let toYear = endYear;
  let toMonth = endMonth;
  if (fromYear * 12 + fromMonth > toYear * 12 + toMonth) {
    fromYear = endYear;
    fromMonth = endMonth;
    toYear = startYear;
    toMonth = startMonth;
  }
  return {
    mode: "custom_range",
    year: fromYear,
    month: fromMonth,
    quarter: Math.floor((fromMonth - 1) / 3) + 1,
    startDate: `${fromYear}-${pad(fromMonth)}-01`,
    endDate: `${toYear}-${pad(toMonth)}-${pad(daysInMonth(toYear, toMonth))}`,
  };
}

export function shiftPersonalPeriod(selection: PersonalPeriodSelection, delta: number): PersonalPeriodSelection {
  if (selection.mode === "custom_range") {
    return selection;
  }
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

function dotted(value: string): string {
  return `${value.slice(0, 4)}.${value.slice(5, 7)}.${value.slice(8, 10)}`;
}

function rangeLabel(selection: PersonalPeriodSelection): string | null {
  if (selection.mode !== "custom_range" || selection.startDate === undefined || selection.endDate === undefined) {
    return null;
  }
  const range = tryNormalizeCustomRange(selection.startDate, selection.endDate);
  if (range === null) {
    return "自定义区间";
  }
  const start = readDate(range.startDate);
  const end = readDate(range.endDate);
  if (start === null || end === null) {
    return "自定义区间";
  }
  if (start.day !== 1 || end.day !== daysInMonth(end.year, end.month)) {
    return `${dotted(range.startDate)} – ${dotted(range.endDate)}`;
  }
  if (start.year === end.year && start.month === end.month) {
    return `${start.year}年${start.month}月`;
  }
  if (start.year === end.year) {
    return `${start.year}年${start.month}月 – ${end.month}月`;
  }
  return `${start.year}年${start.month}月 – ${end.year}年${end.month}月`;
}

export function personalPeriodTitle(selection: PersonalPeriodSelection): string {
  if (selection.mode === "custom_range") {
    return rangeLabel(selection) ?? "自定义区间";
  }
  if (selection.mode === "year") {
    return `${selection.year}年`;
  }
  if (selection.mode === "quarter") {
    return `${selection.year}年 Q${selection.quarter}`;
  }
  return `${selection.year}年${selection.month}月`;
}

export function personalPeriodShortTitle(selection: PersonalPeriodSelection): string {
  if (selection.mode === "custom_range") {
    const label = rangeLabel(selection);
    if (label === null || label.includes(".")) {
      return "自定义区间";
    }
    return label;
  }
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

function flowDate(flow: PeriodFlow): string {
  if (typeof flow.txDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(flow.txDate)) {
    return flow.txDate.slice(0, 10);
  }
  return `${flow.accrualPeriod}-01`;
}

export function summarizePersonalPeriod(flows: readonly PeriodFlow[], selection: PersonalPeriodSelection): PersonalPeriodSummary {
  if (selection.mode === "custom_range") {
    if (selection.startDate === undefined || selection.endDate === undefined) {
      return summarizeTaggedFlows([]);
    }
    let range: { readonly startDate: string; readonly endDate: string };
    try {
      range = normalizeCustomRange(selection.startDate, selection.endDate);
    } catch {
      return summarizeTaggedFlows([]);
    }
    return summarizeTaggedFlows(flows.filter((flow) => {
      const date = flowDate(flow);
      return date >= range.startDate && date <= range.endDate;
    }));
  }
  const allowed = new Set(accrualPeriodsOf(selection));
  return summarizeTaggedFlows(flows.filter((flow) => allowed.has(flow.accrualPeriod)));
}
