const SCALE_BY_CURRENCY = {
  CNY: 2,
  HKD: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  SGD: 2,
  JPY: 0,
} as const;

export type CurrencyCode = keyof typeof SCALE_BY_CURRENCY;

export const SUPPORTED_CURRENCIES = ["CNY", "HKD", "USD", "EUR", "GBP", "SGD", "JPY"] as const satisfies readonly CurrencyCode[];

export class MoneyInputError extends Error {
  readonly reasonCode = "money_not_integer_minor";

  constructor(detail: string) {
    super(detail);
    this.name = "MoneyInputError";
  }
}

function assertSafeIntegerMinor(value: number, label: string): void {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new MoneyInputError(
      `${label} 必须是有限的安全整数最小货币单位，拒绝小数、NaN 与 Infinity。见 ARCHITECTURE.md 第 9.1 节与 RULES.md 第 1 节。`,
    );
  }
}

function assertSumInRange(sum: number): number {
  if (!Number.isSafeInteger(sum)) {
    throw new MoneyInputError(
      "整数相加或相减超出安全整数范围。见 ARCHITECTURE.md 第 9.1 节与 RULES.md 第 1 节。",
    );
  }
  return sum;
}

export function addMinor(left: number, right: number): number {
  assertSafeIntegerMinor(left, "left");
  assertSafeIntegerMinor(right, "right");
  return assertSumInRange(left + right);
}

export function subtractMinor(left: number, right: number): number {
  assertSafeIntegerMinor(left, "left");
  assertSafeIntegerMinor(right, "right");
  return assertSumInRange(left - right);
}

function formatAbs(amountMinor: number, scale: 0 | 2): string {
  const negative = amountMinor < 0;
  const abs = negative ? -amountMinor : amountMinor;
  const digits = String(abs);
  const body =
    scale === 0
      ? digits
      : `${digits.padStart(scale + 1, "0").slice(0, -scale)}.${digits.padStart(scale, "0").slice(-scale)}`;
  return `${negative ? "-" : ""}${body}`;
}

export function minorScale(currency: CurrencyCode): 0 | 2 {
  const scale = SCALE_BY_CURRENCY[currency];
  if (scale !== 0 && scale !== 2) {
    throw new MoneyInputError("不支持的货币小数位。见 ARCHITECTURE.md 第 9.1 节。");
  }
  return scale;
}

export function sumMinor(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    total = addMinor(total, value);
  }
  return total;
}

export function formatMinor(amountMinor: number, currency: CurrencyCode): string {
  assertSafeIntegerMinor(amountMinor, "amountMinor");
  return `${currency} ${formatAbs(amountMinor, minorScale(currency))}`;
}

export function formatMinorDigits(amountMinor: number, scale: 0 | 2): string {
  assertSafeIntegerMinor(amountMinor, "amountMinor");
  return formatAbs(amountMinor, scale);
}

export function parseDecimalToMinor(raw: string, scale: 0 | 2): number | null {
  const trimmed = raw.trim();
  if (scale === 0) {
    const whole = /^(\d{1,9})$/.exec(trimmed);
    if (whole?.[1] === undefined) {
      return null;
    }
    const value = Number(whole[1]);
    return Number.isSafeInteger(value) ? value : null;
  }
  const match = /^(\d{1,9})(?:\.(\d{0,2}))?$/.exec(trimmed);
  if (match?.[1] === undefined) {
    return null;
  }
  const frac = (match[2] ?? "").padEnd(2, "0");
  const combined = `${match[1]}${frac}`.replace(/^0+(?=\d)/, "");
  const value = Number(combined);
  return Number.isSafeInteger(value) ? value : null;
}
