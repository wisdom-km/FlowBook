import { convertMinor, crossRateE6, type CnyPerUnitE6 } from "./currency";
import type { Account, Direction, GroupKind, JournalLine } from "./ledgerTypes";
import { addMinor, subtractMinor, type CurrencyCode } from "./money";

export function signedMinor(groupKind: GroupKind, direction: Direction, amount: number): number {
  const increases = groupKind === "liability" ? direction === "credit" : direction === "debit";
  return increases ? amount : subtractMinor(0, amount);
}

export function nativeBalance(account: Account, lines: readonly JournalLine[]): number {
  let total = account.openingBalanceMinor;
  for (const line of lines) {
    if (line.accountId !== account.id) {
      continue;
    }
    total = addMinor(total, signedMinor(account.groupKind, line.direction, line.amountMinor));
  }
  return total;
}

export function historicalBase(
  account: Account,
  lines: readonly JournalLine[],
  base: CurrencyCode,
): number {
  let total = convertMinor(account.openingBalanceMinor, account.openingRateE6, account.currency, base);
  for (const line of lines) {
    if (line.accountId !== account.id) {
      continue;
    }
    total = addMinor(total, signedMinor(account.groupKind, line.direction, line.baseAmountMinor));
  }
  return total;
}

export function valuationBase(
  account: Account,
  lines: readonly JournalLine[],
  base: CurrencyCode,
  table?: CnyPerUnitE6,
): number {
  const native = nativeBalance(account, lines);
  const rate = crossRateE6(account.currency, base, table);
  return convertMinor(native, rate, account.currency, base);
}
