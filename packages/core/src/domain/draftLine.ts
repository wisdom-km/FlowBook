import type { DraftLine, Direction } from "./ledgerTypes";
import type { LockedAmount } from "./fxLock";

export function draftLine(
  id: string,
  accountId: string,
  direction: Direction,
  locked: LockedAmount,
  taxRateBps: number | null = null,
  taxAmountMinor: number | null = null,
): DraftLine {
  return {
    id,
    accountId,
    direction,
    amountMinor: locked.amountMinor,
    currency: locked.currency,
    exchangeRateE6: locked.exchangeRateE6,
    baseAmountMinor: locked.baseAmountMinor,
    taxRateBps,
    taxAmountMinor,
  };
}
