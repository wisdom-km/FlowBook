import { bigintToSafeNumber, roundDivHalfAway } from "./fixedPoint";
import { MoneyInputError, minorScale, type CurrencyCode } from "./money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";

export interface CnyPerUnitE6 {
  readonly CNY: number;
  readonly HKD: number;
  readonly USD: number;
  readonly EUR: number;
  readonly GBP: number;
  readonly SGD: number;
  readonly JPY: number;
}

export const FALLBACK_CNY_PER_UNIT_E6: CnyPerUnitE6 = Object.freeze({
  CNY: 1_000_000,
  HKD: 920_000,
  USD: 7_200_000,
  EUR: 7_800_000,
  GBP: 9_200_000,
  SGD: 5_400_000,
  JPY: 48_000,
});

function requireRate(rateE6: number): void {
  if (!Number.isSafeInteger(rateE6) || rateE6 <= 0) {
    throw new MoneyInputError("汇率必须是正的安全整数 exchange_rate_e6。见 ARCHITECTURE.md 第 9.1 节。");
  }
}

export function crossRateE6(from: CurrencyCode, to: CurrencyCode, table: CnyPerUnitE6 = FALLBACK_CNY_PER_UNIT_E6): number {
  if (from === to) {
    return 1_000_000;
  }
  requireRate(table[from]);
  requireRate(table[to]);
  return bigintToSafeNumber(roundDivHalfAway(BigInt(table[from]) * 1_000_000n, BigInt(table[to])), "crossRateE6");
}

export function convertMinor(amountMinor: number, rateE6: number, from: CurrencyCode, to: CurrencyCode): number {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new MoneyInputError("换算金额必须是安全整数。见 ARCHITECTURE.md 第 9.1 节。");
  }
  requireRate(rateE6);
  const numerator = BigInt(amountMinor) * BigInt(rateE6) * 10n ** BigInt(minorScale(to));
  const denominator = 1_000_000n * 10n ** BigInt(minorScale(from));
  return bigintToSafeNumber(roundDivHalfAway(numerator, denominator), "baseAmountMinor");
}

export function inferExchangeRateE6(
  sourceMinor: number,
  source: CurrencyCode,
  settledMinor: number,
  settled: CurrencyCode,
): Result<number, DomainError> {
  if (!Number.isSafeInteger(sourceMinor) || !Number.isSafeInteger(settledMinor)) {
    return err(domainError(REASON.moneyNotInteger, "反算汇率的金额必须是安全整数。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  if (sourceMinor <= 0 || settledMinor <= 0) {
    return err(domainError(REASON.rateNotPositive, "反算汇率的两边金额都必须大于 0。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  const numerator = BigInt(settledMinor) * 10n ** BigInt(minorScale(source)) * 1_000_000n;
  const denominator = BigInt(sourceMinor) * 10n ** BigInt(minorScale(settled));
  return ok(bigintToSafeNumber(roundDivHalfAway(numerator, denominator), "exchangeRateE6"));
}
