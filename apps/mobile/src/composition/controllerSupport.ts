import {
  REASON,
  buildMonthBoard,
  domainError,
  err,
  localDay,
  ok,
  verifyInvoiceTotals,
  type ActorContext,
  type CalendarQuery,
  type CommandContext,
  type CompanyCalendarFilter,
  type DomainError,
  type PersonalCalendarFilter,
  type Result,
  type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";

export function personalFilter(value: string): PersonalCalendarFilter {
  if (value === "subscription" || value === "debt_and_card") {
    return value;
  }
  return "all";
}

export function companyFilter(value: string): CompanyCalendarFilter {
  if (value === "subscription_and_fixed" || value === "ar_ap") {
    return value;
  }
  return "all";
}

export function initialCalendar(calendar: { year: number; month: number; filter: string }, day: string) {
  return calendar.month === 0
    ? { ...calendar, year: Number(day.slice(0,4)), month: Number(day.slice(5,7)) }
    : calendar;
}

export function todayOf(nowIso: string): string {
  return nowIso.slice(0, 10);
}

export function financeDay(nowIso: string, workspaceType: Workspace["type"]): string {
  return workspaceType === "personal" ? localDay(new Date(nowIso)) : todayOf(nowIso);
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function calendarQuery(
  store: AppLedger,
  actor: ActorContext,
  workspace: Workspace,
  calendar: { readonly year: number; readonly month: number; readonly filter: string },
  today: string,
): Result<CalendarQuery, DomainError> {
  const rules = store.listRecurringRules(actor, workspace.id);
  if (!rules.ok) {
    return err(rules.error);
  }
  const accounts = store.listAccounts(actor, workspace.id);
  if (!accounts.ok) {
    return err(accounts.error);
  }
  const cards = [];
  for (const account of accounts.value) {
    if (account.dueDay === null || account.archivedAt !== null) {
      continue;
    }
    cards.push({
      accountId: account.id,
      title: account.name,
      dueDay: account.dueDay,
      remindDaysBefore: 3,
    });
  }
  const shared = {
    year: calendar.year,
    month: calendar.month,
    rules: rules.value,
    cards,
    agreements: [],
    workspaceId: workspace.id,
    today,
  };
  if (workspace.type === "personal") {
    return ok({ ...shared, workspaceType: "personal", filter: personalFilter(calendar.filter) });
  }
  return ok({ ...shared, workspaceType: "company", filter: companyFilter(calendar.filter) });
}

export function dueCount(query: CalendarQuery): Result<number, DomainError> {
  const board = buildMonthBoard(query);
  if (!board.ok) {
    return board;
  }
  let count = 0;
  for (const cell of Object.values(board.value.cells)) {
    if (cell.tone === "warning" || cell.tone === "danger") {
      count += cell.items.length;
    }
  }
  return ok(count);
}

export function commandOf(
  actor: ActorContext,
  logger: CommandContext["logger"],
  requestId: string,
  nowIso: string,
): CommandContext {
  return { actor, requestId, logger, nowIso };
}

export function totalsMatch(netMinor: number, taxMinor: number, grossMinor: number, amountMinor: number): Result<true, DomainError> {
  const verified = verifyInvoiceTotals(netMinor, taxMinor, grossMinor);
  if (!verified.ok) {
    return verified;
  }
  if (grossMinor !== amountMinor) {
    return err(domainError(REASON.invoiceTotalsMismatch, "价税合计必须等于入账金额。见 PRD.md AC-05。"));
  }
  return ok(true);
}
