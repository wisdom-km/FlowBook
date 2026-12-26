import { addMinor, subtractMinor, type CurrencyCode } from "./money";

export interface CurrencyHoldingInput {
  readonly currency: CurrencyCode;
  readonly nativeMinor: number;
  readonly baseEquivalentMinor: number;
  readonly included: boolean;
  readonly groupKind: string;
}

export interface CurrencyHolding {
  readonly currency: CurrencyCode;
  readonly nativeMinor: number;
  readonly baseEquivalentMinor: number;
  readonly sharePercent: number;
}

interface RankedHolding {
  readonly currency: CurrencyCode;
  readonly nativeMinor: number;
  readonly baseEquivalentMinor: number;
}

function signed(groupKind: string, amount: number): number {
  return groupKind === "liability" ? subtractMinor(0, amount) : amount;
}

function absolute(amount: number): number {
  return amount < 0 ? subtractMinor(0, amount) : amount;
}

function sharePercent(amountMinor: number, totalAbsMinor: number): number {
  if (totalAbsMinor === 0) {
    return 0;
  }
  const amount = BigInt(absolute(amountMinor));
  const total = BigInt(totalAbsMinor);
  const percent = Number((amount * 100n + total / 2n) / total);
  if (percent < 0) {
    return 0;
  }
  if (percent > 100) {
    return 100;
  }
  return percent;
}

function compareHoldings(left: RankedHolding, right: RankedHolding, base: CurrencyCode): number {
  const leftBase = left.currency === base;
  const rightBase = right.currency === base;
  if (leftBase !== rightBase) {
    return leftBase ? -1 : 1;
  }
  if (left.baseEquivalentMinor !== right.baseEquivalentMinor) {
    return right.baseEquivalentMinor > left.baseEquivalentMinor ? 1 : -1;
  }
  return left.currency.localeCompare(right.currency);
}

export function summarizeCurrencyHoldings(
  rows: readonly CurrencyHoldingInput[],
  base: CurrencyCode,
): readonly CurrencyHolding[] {
  const native = new Map<string, number>();
  const equated = new Map<string, number>();
  for (const row of rows) {
    if (row.included !== true) {
      continue;
    }
    native.set(row.currency, addMinor(native.get(row.currency) ?? 0, signed(row.groupKind, row.nativeMinor)));
    equated.set(row.currency, addMinor(equated.get(row.currency) ?? 0, signed(row.groupKind, row.baseEquivalentMinor)));
  }
  const ranked: RankedHolding[] = [...native.keys()].map((currency) => ({
    currency: currency as CurrencyCode,
    nativeMinor: native.get(currency) ?? 0,
    baseEquivalentMinor: equated.get(currency) ?? 0,
  }));
  ranked.sort((left, right) => compareHoldings(left, right, base));
  let totalAbs = 0;
  for (const row of ranked) {
    totalAbs = addMinor(totalAbs, absolute(row.baseEquivalentMinor));
  }
  return ranked.map((row) => ({
    currency: row.currency,
    nativeMinor: row.nativeMinor,
    baseEquivalentMinor: row.baseEquivalentMinor,
    sharePercent: sharePercent(row.baseEquivalentMinor, totalAbs),
  }));
}
