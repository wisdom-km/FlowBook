import type { CurrencyCode } from "@flowbook/core";

export function oneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  for (const item of allowed) {
    if (item === value) {
      return item;
    }
  }
  throw new Error(`${label} 无效。`);
}

const CURRENCIES = ["CNY", "HKD", "USD", "EUR", "GBP", "SGD", "JPY"] as const;

export function currencyOf(value: string): CurrencyCode {
  return oneOf(value, CURRENCIES, "币种");
}
