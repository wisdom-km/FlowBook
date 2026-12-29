import type { personalCalendarKinds } from "../tokens/personalCalendarPaint";
import { MIN_TOUCH_TARGET } from "../tokens/tokens";

export type PersonalCalendarKind = keyof typeof personalCalendarKinds;
export type PersonalCalendarSelection = "all" | PersonalCalendarKind;

export const personalCalendarFilterGap = 6;

export function personalCalendarFilterColumns(availableWidth: number, fontScale: number): 3 | 6 {
  const filterWidth = Math.max(MIN_TOUCH_TARGET, 28 * fontScale + 12);
  return availableWidth >= 6 * filterWidth + 5 * personalCalendarFilterGap ? 6 : 3;
}

export function groupCalendarItems<T extends { readonly category: PersonalCalendarKind }>(
  items: readonly T[], filter: PersonalCalendarSelection,
) {
  const visible = filter === "all" ? items : items.filter(item => item.category === filter);
  return { items: visible, categories: [...new Set(visible.map(item => item.category))] };
}

export function calendarCategories(
  reminders: readonly PersonalCalendarKind[], items: readonly PersonalCalendarKind[],
): PersonalCalendarKind[] {
  return [...new Set([...reminders, ...items])];
}
