import { MoneyInputError } from "./money";

export function roundDivHalfAway(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    throw new MoneyInputError("定点除法的除数不能为 0。见 ARCHITECTURE.md 第 9.1 节。");
  }
  const negative = (numerator < 0n) !== (denominator < 0n);
  const absoluteNumerator = numerator < 0n ? -numerator : numerator;
  const absoluteDenominator = denominator < 0n ? -denominator : denominator;
  const quotient = absoluteNumerator / absoluteDenominator;
  const remainder = absoluteNumerator % absoluteDenominator;
  const rounded = remainder * 2n >= absoluteDenominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

export function bigintToSafeNumber(value: bigint, label: string): number {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const min = BigInt(Number.MIN_SAFE_INTEGER);
  if (value > max || value < min) {
    throw new MoneyInputError(
      `${label} 超出安全整数范围。见 ARCHITECTURE.md 第 9.1 节与 RULES.md 第 1 节。`,
    );
  }
  return Number(value);
}
