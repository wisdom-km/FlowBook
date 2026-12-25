export const REASON = {
  unbalancedEntry: "unbalanced_entry",
  splitMismatch: "split_mismatch",
  nonPositiveAmount: "non_positive_amount",
  archivedAccount: "archived_account",
  periodLocked: "period_locked",
  accountantPersonalForbidden: "accountant_personal_forbidden",
  workspaceForbidden: "workspace_forbidden",
  notFound: "not_found",
  currencyMismatch: "currency_mismatch",
  invoiceTotalsMismatch: "invoice_totals_mismatch",
  moneyNotInteger: "money_not_integer_minor",
  missingRequestId: "missing_request_id",
  alreadyVoided: "already_voided",
  openAmountExceeded: "open_amount_exceeded",
  rateNotPositive: "rate_not_positive",
  groupKindRejected: "group_kind_rejected",
  recurringRuleRejected: "recurring_rule_rejected",
  pageSelectionRejected: "page_selection_rejected",
  snapshotFailed: "snapshot_failed",
  archiveRejected: "archive_rejected",
  assistantEmpty: "assistant_empty",
  visionRejected: "vision_rejected",
  gatewayFailed: "gateway_failed",
  rateLimited: "rate_limited",
} as const;

export type ReasonCode = (typeof REASON)[keyof typeof REASON];

export interface DomainError {
  readonly reasonCode: ReasonCode;
  readonly message: string;
}

export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function domainError(reasonCode: ReasonCode, message: string): DomainError {
  return { reasonCode, message };
}
