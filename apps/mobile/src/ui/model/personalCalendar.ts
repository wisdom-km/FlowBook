import type { personalCalendarKinds } from "../tokens/personalCalendarPaint";

export type PersonalCalendarKind = keyof typeof personalCalendarKinds;
export type PersonalCalendarSelection = "all" | PersonalCalendarKind;

export function groupCalendarItems<T extends { readonly category: PersonalCalendarKind }>(
  items: readonly T[], filter: PersonalCalendarSelection,
) {
  const visible = filter === "all" ? items : items.filter(item => item.category === filter);
  return { items: visible, categories: [...new Set(visible.map(item => item.category))] };
}
