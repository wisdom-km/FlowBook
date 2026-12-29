export const personalCalendarKinds = {
  reminder: { label: "提醒", ink: "#185BB0" },
  subscription: { label: "订阅", ink: "#7540A4" },
  repayment: { label: "还款", ink: "#9B480A" },
  loan: { label: "借款", ink: "#007167" },
  other: { label: "其他", ink: "#546479" },
} as const;

export type PersonalCalendarKind = keyof typeof personalCalendarKinds;
export type PersonalCalendarSelection = "all" | PersonalCalendarKind;

export function groupCalendarItems<T extends { readonly category: PersonalCalendarKind }>(
  items: readonly T[], filter: PersonalCalendarSelection,
) {
  const visible = filter === "all" ? items : items.filter(item => item.category === filter);
  return { items: visible, categories: [...new Set(visible.map(item => item.category))] };
}
