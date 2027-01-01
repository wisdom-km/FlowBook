import type { EntryKindName } from "../ui/model/dailyModels";

export function manualDescription(kind: EntryKindName, note: string, chip: string): string {
  if (note.trim()) return note.trim();
  if (kind === "expense" || kind === "income") return chip;
  return { transfer: "转账", lending: "借出", borrowing: "借入" }[kind];
}

export const TRANSITION_ACCOUNT_NAMES = ["校准调整", "日常支出", "日常收入"] as const;

export const EXPENSE_CHIPS = ["餐饮", "交通", "购物", "住房", "订阅", "办公"] as const;

export const INCOME_CHIPS = ["工资", "副业"] as const;

export function isTransitionAccount(name: string): boolean {
  return name === "校准调整" || name === "日常支出" || name === "日常收入";
}

export function fundingChoices<T extends { readonly name: string; readonly includeInNetWorth: boolean }>(
  rows: readonly T[],
): readonly T[] {
  return rows.filter((row) => row.includeInNetWorth && !isTransitionAccount(row.name));
}

export function transitionAccountId<T extends { readonly id: string; readonly name: string }>(
  rows: readonly T[],
  kind: "expense" | "income",
): string {
  const name = kind === "income" ? "日常收入" : "日常支出";
  return rows.find((row) => row.name === name)?.id ?? "";
}
