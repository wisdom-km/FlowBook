import type { CurrencyCode } from "./money";

export type WorkspaceType = "personal" | "company";
export type GroupKind = "liquid" | "valuation" | "receivable" | "liability";
export type EntryKind =
  | "standard"
  | "transfer"
  | "refund"
  | "reconcile"
  | "lending"
  | "borrowing"
  | "reimbursement_link"
  | "void";
export type ApprovalStatus = "draft" | "pending" | "approved" | "rejected" | "posted" | "voided";
export type Direction = "debit" | "credit";
export type CategoryKind = "expense" | "income";
export type ActorRole = "owner" | "employee" | "accountant";

export interface Workspace {
  readonly id: string;
  readonly type: WorkspaceType;
  readonly name: string;
  readonly baseCurrency: CurrencyCode;
  readonly archivedAt: string | null;
}

export interface Account {
  readonly id: string;
  readonly workspaceId: string;
  readonly groupKind: GroupKind;
  readonly name: string;
  readonly currency: CurrencyCode;
  readonly includeInNetWorth: boolean;
  readonly openingBalanceMinor: number;
  readonly openingRateE6: number;
  readonly billingDay: number | null;
  readonly dueDay: number | null;
  readonly archivedAt: string | null;
}

export interface JournalEntry {
  readonly id: string;
  readonly workspaceId: string;
  readonly entryKind: EntryKind;
  readonly approvalStatus: ApprovalStatus;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly categoryId: string | null;
  readonly categoryKind: CategoryKind | null;
  readonly source: string | null;
  readonly importFingerprint: string | null;
  readonly linkedEntryId: string | null;
  readonly parentEntryId: string | null;
  readonly lockedAt: string | null;
  readonly createdBy: string;
  readonly approvedBy: string | null;
}

export interface JournalLine {
  readonly id: string;
  readonly entryId: string;
  readonly accountId: string;
  readonly direction: Direction;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly exchangeRateE6: number;
  readonly baseAmountMinor: number;
  readonly taxRateBps: number | null;
  readonly taxAmountMinor: number | null;
}

export interface SettlementLink {
  readonly id: string;
  readonly workspaceId: string;
  readonly fromEntryId: string;
  readonly toEntryId: string;
  readonly amountMinor: number;
}

export interface ActorContext {
  readonly userId: string;
  readonly role: ActorRole;
  readonly authorizedWorkspaceIds: readonly string[];
}

export interface PeriodLock {
  readonly workspaceId: string;
  readonly accrualPeriod: string;
  readonly lockedAt: string;
}

export interface DraftLine {
  readonly id: string;
  readonly accountId: string;
  readonly direction: Direction;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly exchangeRateE6: number;
  readonly baseAmountMinor: number;
  readonly taxRateBps: number | null;
  readonly taxAmountMinor: number | null;
}

export interface DraftEntry {
  readonly id: string;
  readonly workspaceId: string;
  readonly entryKind: EntryKind;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly categoryId: string | null;
  readonly categoryKind: CategoryKind | null;
  readonly source: string | null;
  readonly linkedEntryId: string | null;
  readonly parentEntryId: string | null;
  readonly importFingerprint?: string | null;
  readonly approvalStatus?: ApprovalStatus;
  readonly lines: readonly DraftLine[];
}
