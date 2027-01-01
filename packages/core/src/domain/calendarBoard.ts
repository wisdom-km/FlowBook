import type { CurrencyCode } from "./money";
import { daysInMonth, advanceNextRunDate, dayDistance, parseIsoDate, type BillingCycle, type RecurringRule } from "./recurring";
import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";

export type CalendarTone = "danger" | "warning" | "info";
export type PersonalCalendarFilter = "all" | "subscription" | "debt_and_card";
export type CompanyCalendarFilter = "all" | "subscription_and_fixed" | "ar_ap";
export type CalendarFamily = "reminder" | "subscription" | "fixed" | "salary" | "debt" | "ar_ap";

export interface CalendarItem {
  readonly localTime?: string;
  readonly singleOccurrence?: boolean;
  readonly id: string;
  readonly date: string;
  readonly tone: CalendarTone;
  readonly family: CalendarFamily;
  readonly kind: "reminder" | "renewal" | "trial" | "to_cancel" | "bill" | "salary" | "card_due" | "debt" | "ar_ap";
  readonly title: string;
  readonly amountMinor: number | null;
  readonly currency: CurrencyCode | null;
  readonly cycle: BillingCycle | null;
  readonly intervalDays: number | null;
  readonly remindDaysBefore: number;
  readonly accountId: string | null;
}

export interface CardDue {
  readonly accountId: string;
  readonly title: string;
  readonly dueDay: number;
  readonly remindDaysBefore: number;
}

export interface AgreedDate {
  readonly id: string;
  readonly date: string;
  readonly kind: "lending" | "receivable" | "payable";
  readonly title: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

export interface DayCell {
  readonly tone: CalendarTone;
  readonly items: readonly CalendarItem[];
}

export interface MonthBoard {
  readonly year: number;
  readonly month: number;
  readonly cells: Readonly<Record<string, DayCell>>;
}

interface CalendarSources {
  readonly year: number;
  readonly month: number;
  readonly rules: readonly RecurringRule[];
  readonly cards: readonly CardDue[];
  readonly agreements: readonly AgreedDate[];
  readonly workspaceId?: string;
  readonly today?: string;
}

export type CalendarQuery = CalendarSources &
  (
    | { readonly workspaceType: "personal"; readonly filter: PersonalCalendarFilter }
    | { readonly workspaceType: "company"; readonly filter: CompanyCalendarFilter }
  );

function stronger(left: CalendarTone, right: CalendarTone): CalendarTone {
  const rank = { info: 1, warning: 2, danger: 3 } as const;
  return rank[left] >= rank[right] ? left : right;
}

function familyOf(kind: RecurringRule["ruleKind"]): CalendarFamily {
  if (kind === "subscription") {
    return "subscription";
  }
  if (kind === "salary") {
    return "salary";
  }
  return "fixed";
}

function monthDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function elevate(tone: CalendarTone, date: string, today: string): Result<CalendarTone, DomainError> {
  const diff = dayDistance(today, date);
  if (!diff.ok) {
    return diff;
  }
  if (diff.value < 0) {
    return ok(stronger(tone, "danger"));
  }
  if (diff.value <= 3) {
    return ok(stronger(tone, "warning"));
  }
  return ok(tone);
}

function inMonth(date: string, year: number, month: number): boolean {
  return date.startsWith(`${year}-${String(month).padStart(2, "0")}-`);
}

function allowed(query: CalendarQuery, family: CalendarFamily): boolean {
  if (query.workspaceType === "personal") {
    if (query.filter === "subscription") {
      return family === "subscription";
    }
    if (query.filter === "debt_and_card") {
      return family === "debt";
    }
    return family !== "ar_ap";
  }
  if (query.filter === "subscription_and_fixed") {
    return family === "subscription" || family === "fixed";
  }
  if (query.filter === "ar_ap") {
    return family === "ar_ap";
  }
  return family === "subscription" || family === "fixed" || family === "salary" || family === "ar_ap";
}

function pushRuleDates(
  staged: CalendarItem[],
  rule: RecurringRule,
  year: number,
  month: number,
): Result<void, DomainError> {
  const anchor = parseIsoDate(rule.nextRunDate);
  if (!anchor.ok) {
    return anchor;
  }
  const start = monthDate(year, month, 1);
  const end = monthDate(year, month, daysInMonth(year, month));
  let cursor = rule.nextRunDate;
  for (let guard = 0; guard < 500 && cursor < start; guard += 1) {
    const next = advanceNextRunDate(cursor, rule.billingCycle, rule.intervalDays, anchor.value.day);
    if (!next.ok) {
      return next;
    }
    cursor = next.value;
  }
  const tone = rule.toCancel ? "danger" : rule.lastActualAmountMinor !== null && rule.lastActualAmountMinor > rule.amountMinor ? "warning" : "info";
  const family = familyOf(rule.ruleKind);
  const kind = rule.ruleKind === "subscription" ? "renewal" : rule.ruleKind === "salary" ? "salary" : "bill";
  for (let guard = 0; guard < 40 && cursor <= end; guard += 1) {
    if (cursor >= start) {
      staged.push({
        id: `${rule.id}:${cursor}`,
        date: cursor,
        tone,
        family,
        kind,
        title: rule.name,
        amountMinor: rule.amountMinor,
        currency: rule.currency,
        cycle: rule.billingCycle,
        intervalDays: rule.intervalDays,
        remindDaysBefore: rule.remindDaysBefore,
        accountId: rule.accountId,
      });
    }
    const next = advanceNextRunDate(cursor, rule.billingCycle, rule.intervalDays, anchor.value.day);
    if (!next.ok) {
      return next;
    }
    if (next.value <= cursor) {
      break;
    }
    cursor = next.value;
  }
  return ok(undefined);
}

export function buildMonthBoard(query: CalendarQuery): Result<MonthBoard, DomainError> {
  if (!Number.isSafeInteger(query.year) || query.month < 1 || query.month > 12) {
    return err(domainError(REASON.recurringRuleRejected, "月历月份必须是 1 到 12。见 PRD.md AC-12。"));
  }
  const staged: CalendarItem[] = [];
  if (query.today !== undefined) {
    const parsedToday = parseIsoDate(query.today);
    if (!parsedToday.ok) {
      return parsedToday;
    }
  }
  for (const rule of query.rules) {
    if (query.workspaceId !== undefined && rule.workspaceId !== query.workspaceId) {
      continue;
    }
    if (rule.status !== "active") {
      continue;
    }
    const family = familyOf(rule.ruleKind);
    if (allowed(query, family)) {
      const pushed = pushRuleDates(staged, rule, query.year, query.month);
      if (!pushed.ok) {
        return pushed;
      }
    }
    if (rule.ruleKind === "subscription" && rule.trialEndDate !== null && inMonth(rule.trialEndDate, query.year, query.month) && allowed(query, "subscription")) {
      const trial = parseIsoDate(rule.trialEndDate);
      if (!trial.ok) {
        return trial;
      }
      staged.push({
        id: `${rule.id}:trial`,
        date: rule.trialEndDate,
        tone: "danger",
        family: "subscription",
        kind: "trial",
        title: rule.name,
        amountMinor: null,
        currency: rule.currency,
        cycle: null,
        intervalDays: null,
        remindDaysBefore: rule.remindDaysBefore,
        accountId: rule.accountId,
      });
    }
    if (rule.toCancel && allowed(query, family)) {
      const marker = `${rule.id}:cancel`;
      if (!staged.some((item) => item.id.startsWith(`${rule.id}:`) && item.date === rule.nextRunDate && inMonth(rule.nextRunDate, query.year, query.month))) {
        if (inMonth(rule.nextRunDate, query.year, query.month)) {
          staged.push({
            id: marker,
            date: rule.nextRunDate,
            tone: "danger",
            family,
            kind: "to_cancel",
            title: rule.name,
            amountMinor: rule.amountMinor,
            currency: rule.currency,
            cycle: rule.billingCycle,
            intervalDays: rule.intervalDays,
            remindDaysBefore: rule.remindDaysBefore,
            accountId: rule.accountId,
          });
        }
      }
    }
  }
  if (allowed(query, "debt")) {
    for (const card of query.cards) {
      if (!Number.isSafeInteger(card.dueDay) || card.dueDay < 1 || card.dueDay > 31) {
        return err(domainError(REASON.recurringRuleRejected, "还款日必须是 1 到 31。见 PRD.md AC-12。"));
      }
      staged.push({
        id: `card:${card.accountId}`,
        date: monthDate(query.year, query.month, Math.min(card.dueDay, daysInMonth(query.year, query.month))),
        tone: "warning",
        family: "debt",
        kind: "card_due",
        title: card.title,
        amountMinor: null,
        currency: null,
        cycle: null,
        intervalDays: null,
        remindDaysBefore: card.remindDaysBefore,
        accountId: card.accountId,
      });
    }
  }
  for (const agreement of query.agreements) {
    const family = agreement.kind === "lending" ? "debt" : "ar_ap";
    if (!allowed(query, family) || !inMonth(agreement.date, query.year, query.month)) {
      continue;
    }
    const parsed = parseIsoDate(agreement.date);
    if (!parsed.ok) {
      return parsed;
    }
    staged.push({
      id: agreement.id,
      date: agreement.date,
      tone: "info",
      family,
      kind: family === "debt" ? "debt" : "ar_ap",
      title: agreement.title,
      amountMinor: agreement.amountMinor,
      currency: agreement.currency,
      cycle: null,
      intervalDays: null,
      remindDaysBefore: 0,
      accountId: null,
    });
  }
  const cells: Record<string, DayCell> = {};
  for (const raw of staged) {
    let item = raw;
    if (query.today !== undefined) {
      const raised = elevate(raw.tone, raw.date, query.today);
      if (!raised.ok) {
        return raised;
      }
      item = raised.value === raw.tone ? raw : { ...raw, tone: raised.value };
    }
    const existing = cells[item.date];
    if (!existing) {
      cells[item.date] = { tone: item.tone, items: [item] };
      continue;
    }
    cells[item.date] = { tone: stronger(existing.tone, item.tone), items: [...existing.items, item] };
  }
  return ok({ year: query.year, month: query.month, cells });
}

export function dayCell(board: MonthBoard, date: string): DayCell {
  return board.cells[date] ?? { tone: "info", items: [] };
}
