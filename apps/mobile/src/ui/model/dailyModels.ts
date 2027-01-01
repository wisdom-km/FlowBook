import type { CurrencyCode, PersonalPeriodSelection } from "@flowbook/core";

export type StreamFilter = "all" | "expense" | "income" | "transfer" | "lending_refund";
export type EntryBadge = "void" | "refund" | "advance";
export type EntryKindName = "expense" | "income" | "transfer" | "lending" | "borrowing";
export type AccountAction = "reconcile" | "valuation" | "opening";

interface PricingEvidence {
  readonly originalCurrency: CurrencyCode;
  readonly originalMinor: number;
  readonly estimated: boolean;
  readonly referenceDate: string | null;
  readonly referenceSource: string | null;
}

export interface StreamRowModel {
  readonly entryId: string;
  readonly date: string;
  readonly description: string;
  readonly kindLabel: string;
  readonly badge: EntryBadge | null;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly baseMinor: number;
  readonly baseCurrency: CurrencyCode;
  readonly rateE6: number;
  readonly rateLabel: string;
  readonly flowSign: "expense" | "income" | "neutral";
  readonly accountName: string;
  readonly bankPresetCode: string | null;
  readonly crossCurrency: boolean;
  readonly pricing?: PricingEvidence;
}

export interface StreamDayModel {
  readonly date: string;
  readonly expenseMinor: number;
  readonly incomeMinor: number;
  readonly rows: readonly StreamRowModel[];
}

export interface StreamModel {
  readonly ok: true;
  readonly days: readonly StreamDayModel[];
}

export interface EntryLineModel {
  readonly accountName: string;
  readonly direction: "debit" | "credit";
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly rateE6: number;
  readonly rateLabel: string;
  readonly baseMinor: number;
}

export interface EntryDetailModel {
  readonly canRefund: boolean;
  readonly canCorrectAssistantAmount?: true;
  readonly ok: true;
  readonly entryId: string;
  readonly description: string;
  readonly categoryId: string | null;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly locked: boolean;
  readonly voided: boolean;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly rateE6: number;
  readonly rateLabel: string;
  readonly pricing?: PricingEvidence;
  readonly suggestion: { readonly description: string; readonly categoryId: string | null } | null;
  readonly lines: readonly EntryLineModel[];
}

export interface FinancialReminderAction {
  readonly id: string;
  readonly title: string;
}

interface SubscriptionPriceModel {
  readonly id: string;
  readonly name: string;
  readonly monthlyMinor: number;
  readonly originalCharge?: { readonly amountMinor: number; readonly currency: CurrencyCode };
}

export interface SubscriptionRowModel extends SubscriptionPriceModel {
  readonly annualMinor: number;
  readonly trialEnding: boolean;
  readonly toCancel: boolean;
}

export interface PersonalCategoryShare {
  readonly categoryId: string;
  readonly name: string;
  readonly amountMinor: number;
  readonly shareBps: number;
  readonly percent: number;
}

export interface PersonalHubModel {
  readonly ok: true;
  readonly currency: CurrencyCode;
  readonly today: string;
  readonly selection: PersonalPeriodSelection;
  readonly periodTitle: string;
  readonly periodShortTitle: string;
  readonly expenseMinor: number;
  readonly netExpenseMinor: number;
  readonly incomeMinor: number;
  readonly categories: readonly PersonalCategoryShare[];
  readonly monthlyMinor: number;
  readonly annualMinor: number;
  readonly subscriptionEstimate?: true;
  readonly subscriptions: readonly SubscriptionRowModel[];
}

export interface OpenBalanceModel {
  readonly id: string;
  readonly title: string;
  readonly amountMinor: number;
  readonly kind: "receivable" | "payable";
}

export interface CompanyHubModel {
  readonly ok: true;
  readonly currency: CurrencyCode;
  readonly incomeMinor: number;
  readonly expenseMinor: number;
  readonly profitMinor: number;
  readonly missingReceipts: number;
  readonly pendingApprovals: number;
  readonly openItems: readonly OpenBalanceModel[];
  readonly period: string;
  readonly periodLocked: boolean;
}

export interface RatePreviewModel {
  readonly ok: true;
  readonly crossCurrency: boolean;
  readonly pricing?: PricingEvidence;
  readonly rateE6: number | null;
  readonly rateLabel: string | null;
}

export interface AccountDetailModel {
  readonly ok: true;
  readonly accountId: string;
  readonly name: string;
  readonly currency: CurrencyCode;
  readonly baseCurrency: CurrencyCode;
  readonly balanceMinor: number;
  readonly credit?: { limit: number | null; billing: number | null; due: number | null };
  readonly tail: string;
  readonly bankPresetCode: string | null;
  readonly includeInNetWorth: boolean;
  readonly groupKind: "liquid" | "valuation" | "receivable" | "liability";
  readonly action: AccountAction;
  readonly subscriptionMonthlyMinor: number;
  readonly subscriptionEstimate?: true;
  readonly subscriptions: readonly SubscriptionPriceModel[];
  readonly recent: readonly { readonly entryId: string; readonly date: string; readonly description: string; readonly amountMinor: number; readonly currency: CurrencyCode }[];
}

export interface LoanRowModel {
  readonly entryId: string;
  readonly description: string;
  readonly kind: "lending" | "borrowing";
  readonly principalMinor: number;
  readonly repaidMinor: number;
  readonly openMinor: number;
  readonly currency: CurrencyCode;
}

export interface AdvanceRowModel {
  readonly personalEntryId: string;
  readonly description: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

export interface LendingBoardModel {
  readonly ok: true;
  readonly currency: CurrencyCode;
  readonly loans: readonly LoanRowModel[];
  readonly advances: readonly AdvanceRowModel[];
}

export interface EntryFormInput {
  readonly kind: EntryKindName;
  readonly description: string;
  readonly txDate: string;
  readonly amountText: string;
  readonly settledText?: string;
  readonly paymentAccountId: string;
  readonly otherAccountId: string;
}

export interface RatePreviewInput {
  readonly kind: EntryKindName;
  readonly amountText: string;
  readonly settledText: string;
  readonly paymentAccountId: string;
  readonly otherAccountId: string;
}
