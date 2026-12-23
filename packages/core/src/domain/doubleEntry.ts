import { addMinor } from "./money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";

export interface BalanceLine {
  readonly direction: "debit" | "credit";
  readonly baseAmountMinor: number;
}

export function assertPositiveMinor(value: number, label: string): Result<number, DomainError> {
  if (!Number.isSafeInteger(value)) {
    return err(domainError(REASON.moneyNotInteger, `${label} 必须是安全整数。见 ARCHITECTURE.md 第 9.1 节。`));
  }
  if (value <= 0) {
    return err(domainError(REASON.nonPositiveAmount, `${label} 必须大于 0。见 PRD.md 第 7 节。`));
  }
  return ok(value);
}

export function assertBalanced(lines: readonly BalanceLine[]): Result<void, DomainError> {
  if (lines.length < 2) {
    return err(domainError(REASON.unbalancedEntry, "同一分录至少两行，且借贷必须相等。见 PRD.md AC-01。"));
  }
  let debit = 0;
  let credit = 0;
  for (const line of lines) {
    const amount = assertPositiveMinor(line.baseAmountMinor, "baseAmountMinor");
    if (!amount.ok) {
      return amount;
    }
    if (line.direction === "debit") {
      debit = addMinor(debit, line.baseAmountMinor);
    } else {
      credit = addMinor(credit, line.baseAmountMinor);
    }
  }
  if (debit !== credit) {
    return err(
      domainError(REASON.unbalancedEntry, "同一 entry 的本位币借方合计必须严格等于贷方合计。见 PRD.md AC-01。"),
    );
  }
  return ok(undefined);
}

export function assertSplitSum(parentMinor: number, partMinors: readonly number[]): Result<number, DomainError> {
  const parent = assertPositiveMinor(parentMinor, "parentMinor");
  if (!parent.ok) {
    return parent;
  }
  if (partMinors.length === 0) {
    return err(domainError(REASON.splitMismatch, "拆单至少要有一行子金额。见 PRD.md 第 7 节。"));
  }
  let total = 0;
  for (const part of partMinors) {
    const checked = assertPositiveMinor(part, "splitMinor");
    if (!checked.ok) {
      return checked;
    }
    total = addMinor(total, part);
  }
  if (total !== parentMinor) {
    return err(domainError(REASON.splitMismatch, "拆单子行金额之和必须严格等于主单。见 PRD.md 第 7 节。"));
  }
  return ok(total);
}
