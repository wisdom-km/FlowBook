import type { CnyPerUnitE6 } from "./currency";
import { convertMinor, crossRateE6 } from "./currency";
import { bigintToSafeNumber, roundDivHalfAway } from "./fixedPoint";
import { MoneyInputError, addMinor, type CurrencyCode } from "./money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";

export type RuleKind = "subscription" | "bill" | "salary";
export type RecurringMode = "auto_post" | "floating_draft";
export type BillingCycle = "weekly" | "monthly" | "quarterly" | "yearly" | "custom_days";
export type RuleStatus = "active" | "paused" | "cancelled";

export interface RecurringRule {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly ruleKind: RuleKind;
  readonly mode: RecurringMode;
  readonly billingCycle: BillingCycle;
  readonly intervalDays: number | null;
  readonly accountId: string;
  readonly currency: CurrencyCode;
  readonly amountMinor: number;
  readonly nextRunDate: string;
  readonly autoRenew: boolean;
  readonly trialEndDate: string | null;
  readonly toCancel: boolean;
  readonly remindDaysBefore: number;
  readonly status: RuleStatus;
  readonly lastActualAmountMinor: number | null;
}

export interface RecurringProjection {
  readonly monthlyEquivalentMinor: number;
  readonly annualProjectedMinor: number;
}

export interface DueAction {
  readonly ruleId: string;
  readonly action: RecurringMode;
  readonly runDate: string;
}

export interface RuleAlert {
  readonly ruleId: string;
  readonly code: "trial_ending" | "to_cancel" | "price_increase";
  readonly tone: "danger" | "warning";
}

export interface DueEvaluation {
  readonly actions: readonly DueAction[];
  readonly alerts: readonly RuleAlert[];
}

interface CivilDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function failMoney(error: unknown): Result<never, DomainError> | null {
  if (error instanceof MoneyInputError) {
    return err(domainError(REASON.moneyNotInteger, error.message));
  }
  return null;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
    return leap ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

export function parseIsoDate(value: string): Result<CivilDate, DomainError> {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!matched) {
    return err(domainError(REASON.recurringRuleRejected, "日期必须是 YYYY-MM-DD。见 PRD.md AC-11。"));
  }
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return err(domainError(REASON.recurringRuleRejected, "日期不是有效的公历日。见 PRD.md AC-11。"));
  }
  return ok({ year, month, day });
}

function formatIso(date: CivilDate): string {
  const month = String(date.month).padStart(2, "0");
  const day = String(date.day).padStart(2, "0");
  return `${date.year}-${month}-${day}`;
}

function daysFromCivil(date: CivilDate): number {
  let year = date.year;
  if (date.month <= 2) {
    year -= 1;
  }
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const monthShift = date.month > 2 ? -3 : 9;
  const dayOfYear = Math.floor((153 * (date.month + monthShift) + 2) / 5) + date.day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

function civilFromDays(serial: number): CivilDate {
  const shifted = serial + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365,
  );
  let year = yearOfEra + era * 400;
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthPart = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthPart + 2) / 5) + 1;
  const month = monthPart + (monthPart < 10 ? 3 : -9);
  if (month <= 2) {
    year += 1;
  }
  return { year, month, day };
}

function addDays(date: CivilDate, days: number): CivilDate {
  return civilFromDays(daysFromCivil(date) + days);
}

function addMonths(date: CivilDate, months: number, anchorDay: number): CivilDate {
  const index = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const day = Math.min(anchorDay, daysInMonth(year, month));
  return { year, month, day };
}

function cycleMonths(cycle: BillingCycle): number | null {
  if (cycle === "monthly") {
    return 1;
  }
  if (cycle === "quarterly") {
    return 3;
  }
  if (cycle === "yearly") {
    return 12;
  }
  return null;
}

export function advanceNextRunDate(
  isoDate: string,
  cycle: BillingCycle,
  intervalDays: number | null,
  monthAnchorDay?: number,
): Result<string, DomainError> {
  const parsed = parseIsoDate(isoDate);
  if (!parsed.ok) {
    return parsed;
  }
  const months = cycleMonths(cycle);
  if (months !== null) {
    const anchor = monthAnchorDay ?? parsed.value.day;
    if (!Number.isSafeInteger(anchor) || anchor < 1 || anchor > 31) {
      return err(domainError(REASON.recurringRuleRejected, "月底对齐的锚点日必须是 1 到 31。见 PRD.md AC-11。"));
    }
    return ok(formatIso(addMonths(parsed.value, months, anchor)));
  }
  const step = cycle === "weekly" ? 7 : intervalDays;
  if (step === null || !Number.isSafeInteger(step) || step <= 0) {
    return err(domainError(REASON.recurringRuleRejected, "自定义周期的间隔天数必须是正整数。见 PRD.md AC-11。"));
  }
  return ok(formatIso(addDays(parsed.value, step)));
}

function annualScale(cycle: BillingCycle, intervalDays: number | null): Result<{ mul: bigint; div: bigint }, DomainError> {
  if (cycle === "weekly") {
    return ok({ mul: 52n, div: 1n });
  }
  if (cycle === "monthly") {
    return ok({ mul: 12n, div: 1n });
  }
  if (cycle === "quarterly") {
    return ok({ mul: 4n, div: 1n });
  }
  if (cycle === "yearly") {
    return ok({ mul: 1n, div: 1n });
  }
  if (intervalDays === null || !Number.isSafeInteger(intervalDays) || intervalDays <= 0) {
    return err(domainError(REASON.recurringRuleRejected, "自定义周期的间隔天数必须是正整数。见 PRD.md AC-11。"));
  }
  return ok({ mul: 365n, div: BigInt(intervalDays) });
}

export function projectRecurring(
  rule: Pick<RecurringRule, "amountMinor" | "currency" | "billingCycle" | "intervalDays">,
  base: CurrencyCode,
  rateE6?: number | null,
  table?: CnyPerUnitE6,
): Result<RecurringProjection, DomainError> {
  if (!Number.isSafeInteger(rule.amountMinor) || rule.amountMinor <= 0) {
    return err(domainError(REASON.nonPositiveAmount, "周期金额必须是大于 0 的整数。见 PRD.md AC-11。"));
  }
  const scale = annualScale(rule.billingCycle, rule.intervalDays);
  if (!scale.ok) {
    return scale;
  }
  const rate = rateE6 ?? (rule.currency === base ? 1_000_000 : crossRateE6(rule.currency, base, table));
  try {
    const basePerCycle = convertMinor(rule.amountMinor, rate, rule.currency, base);
    const annual = bigintToSafeNumber(
      roundDivHalfAway(BigInt(basePerCycle) * scale.value.mul, scale.value.div),
      "annualProjectedMinor",
    );
    const monthly = bigintToSafeNumber(roundDivHalfAway(BigInt(annual), 12n), "monthlyEquivalentMinor");
    return ok({ monthlyEquivalentMinor: monthly, annualProjectedMinor: annual });
  } catch (error) {
    const mapped = failMoney(error);
    if (mapped) {
      return mapped;
    }
    throw error;
  }
}

export function monthlyEquivalentMinor(
  rule: Pick<RecurringRule, "amountMinor" | "currency" | "billingCycle" | "intervalDays">,
  base: CurrencyCode,
  rateE6?: number | null,
  table?: CnyPerUnitE6,
): Result<number, DomainError> {
  const projected = projectRecurring(rule, base, rateE6, table);
  if (!projected.ok) {
    return projected;
  }
  return ok(projected.value.monthlyEquivalentMinor);
}

export function annualProjectedMinor(
  rule: Pick<RecurringRule, "amountMinor" | "currency" | "billingCycle" | "intervalDays">,
  base: CurrencyCode,
  rateE6?: number | null,
  table?: CnyPerUnitE6,
): Result<number, DomainError> {
  const projected = projectRecurring(rule, base, rateE6, table);
  if (!projected.ok) {
    return projected;
  }
  return ok(projected.value.annualProjectedMinor);
}

export function dayDistance(from: string, to: string): Result<number, DomainError> {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start.ok) {
    return start;
  }
  if (!end.ok) {
    return end;
  }
  return ok(daysFromCivil(end.value) - daysFromCivil(start.value));
}

export function evaluateDueRules(rules: readonly RecurringRule[], today: string): Result<DueEvaluation, DomainError> {
  const todayOk = parseIsoDate(today);
  if (!todayOk.ok) {
    return todayOk;
  }
  const actions: DueAction[] = [];
  const alerts: RuleAlert[] = [];
  for (const rule of rules) {
    if (rule.status !== "active") {
      continue;
    }
    if (rule.nextRunDate <= today) {
      const runDate = parseIsoDate(rule.nextRunDate);
      if (!runDate.ok) {
        return runDate;
      }
      actions.push({ ruleId: rule.id, action: rule.mode, runDate: rule.nextRunDate });
    }
    if (rule.trialEndDate !== null) {
      const untilTrial = dayDistance(today, rule.trialEndDate);
      if (!untilTrial.ok) {
        return untilTrial;
      }
      if (untilTrial.value >= 0 && untilTrial.value <= rule.remindDaysBefore) {
        alerts.push({ ruleId: rule.id, code: "trial_ending", tone: "danger" });
      }
    }
    if (rule.toCancel) {
      alerts.push({ ruleId: rule.id, code: "to_cancel", tone: "danger" });
    }
    if (rule.lastActualAmountMinor !== null && rule.lastActualAmountMinor > rule.amountMinor) {
      alerts.push({ ruleId: rule.id, code: "price_increase", tone: "warning" });
    }
  }
  return ok({ actions, alerts });
}

export function subscriptionsByAccount(
  rules: readonly RecurringRule[],
  accountId: string,
  base: CurrencyCode,
  rateE6?: number | null,
  table?: CnyPerUnitE6,
): Result<{ readonly rules: readonly RecurringRule[]; readonly monthlyTotalMinor: number }, DomainError> {
  const matched = rules.filter(
    (rule) => rule.ruleKind === "subscription" && rule.status === "active" && rule.accountId === accountId,
  );
  let monthlyTotalMinor = 0;
  for (const rule of matched) {
    const monthly = monthlyEquivalentMinor(rule, base, rateE6, table);
    if (!monthly.ok) {
      return monthly;
    }
    monthlyTotalMinor = addMinor(monthlyTotalMinor, monthly.value);
  }
  return ok({ rules: matched, monthlyTotalMinor });
}
