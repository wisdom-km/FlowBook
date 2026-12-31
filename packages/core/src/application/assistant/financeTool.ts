import { SUPPORTED_CURRENCIES, type CurrencyCode } from "../../domain/money";
import { parseIsoDate } from "../../domain/recurring";
import { stringToken, type WireObject } from "./assistantWire";

export type FinanceQueryKind = "balances" | "bills" | "subscriptions" | "account_identity";
export type FinancePeriod = "current_month" | "previous_month" | "next_month" | "current_year" | "range";

export interface FinanceProposal {
  readonly kind: "finance-read";
  readonly queryKind: FinanceQueryKind;
  readonly source: string;
  readonly accountRef?: string;
  readonly secondAccountRef?: string;
  readonly accountTitle?: string;
  readonly scope?: "all";
  readonly categoryTitle?: string;
  readonly categoryScope?: "all";
  readonly subscriptionTitle?: string;
  readonly currency?: CurrencyCode;
  readonly period?: FinancePeriod;
  readonly month?: string;
  readonly periodSource?: string;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly continuation?: "previous";
  readonly page?: number;
}

export const financeWireKeys = [
  "source", "queryKind", "accountRef", "secondAccountRef", "accountTitle", "scope", "categoryTitle", "categoryScope", "subscriptionTitle",
  "currency", "period", "month", "periodSource", "startDate", "endDate", "continuation", "page",
] as const;

function isQueryKind(value: unknown): value is FinanceQueryKind {
  return value === "balances" || value === "bills" || value === "subscriptions" || value === "account_identity";
}

function isPeriod(value: unknown): value is FinancePeriod {
  return value === "current_month" || value === "previous_month" || value === "next_month" ||
    value === "current_year" || value === "range";
}

export function readFinanceProposal(args: WireObject, source: string): FinanceProposal | null {
  const keys: readonly string[] = financeWireKeys;
  const fields: Record<string, string> = {};
  for (const [key, value] of args) {
    if (!keys.includes(key)) return null;
    if (key === "page") continue;
    const decoded = stringToken(value);
    if (typeof decoded !== "string" || !decoded.trim() || decoded.length > (key === "source" ? 2000 : 120)) return null;
    fields[key] = decoded;
  }
  const { queryKind, accountRef, secondAccountRef, accountTitle, scope, categoryTitle, categoryScope, subscriptionTitle, currency,
    period, month, periodSource, startDate, endDate, continuation } = fields;
  const rawPage = args.get("page");
  const page = typeof rawPage === "string" && /^[1-9]\d{0,3}$/.test(rawPage) ? Number(rawPage) : undefined;
  const code = SUPPORTED_CURRENCIES.find(value => value === currency);
  if (!isQueryKind(queryKind) || (currency && !code) || (args.has("page") && page === undefined) ||
      (accountRef && !/^A[1-9]\d{0,3}$/.test(accountRef)) ||
      (secondAccountRef && (!accountRef || !/^A[1-9]\d{0,3}$/.test(secondAccountRef) || accountRef === secondAccountRef)) ||
      (scope && (scope !== "all" || accountRef || accountTitle)) ||
      (continuation && continuation !== "previous") || (period && !isPeriod(period)) ||
      (month && !parseIsoDate(month + "-01").ok) ||
      ((startDate || endDate) && (period && period !== "range" || month || !startDate || !endDate ||
        !parseIsoDate(startDate).ok || !parseIsoDate(endDate).ok)) ||
      (period === "range" && !startDate && !month) ||
      ((categoryTitle || categoryScope) && queryKind !== "bills") ||
      (categoryScope && (categoryScope !== "all" || !!categoryTitle)) || (subscriptionTitle && queryKind !== "subscriptions") ||
      ((queryKind === "balances" || queryKind === "account_identity") && (period || month || periodSource || startDate || endDate))) return null;
  return { kind: "finance-read", queryKind, source, accountRef, secondAccountRef, accountTitle,
    scope: scope === "all" ? scope : undefined, categoryTitle, categoryScope: categoryScope === "all" ? categoryScope : undefined, subscriptionTitle, currency: code,
    period: isPeriod(period) ? period : startDate ? "range" : undefined, month, periodSource, startDate, endDate, continuation: continuation === "previous" ? continuation : undefined, page };
}
