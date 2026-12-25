import { addMinor, crossRateE6, FALLBACK_CNY_PER_UNIT_E6, type CnyPerUnitE6, type CurrencyCode } from "@flowbook/core";

export interface CurrencyTotal {
  readonly currency: CurrencyCode;
  readonly nativeMinor: number;
  readonly baseEquivalentMinor: number;
}

export function currencyTotalsOf(
  rows: readonly {
    readonly currency: CurrencyCode;
    readonly nativeMinor: number;
    readonly baseEquivalentMinor: number;
    readonly included: boolean;
    readonly groupKind: string;
  }[],
  base: CurrencyCode,
): readonly CurrencyTotal[] {
  const native = new Map<string, number>();
  const equated = new Map<string, number>();
  for (const row of rows) {
    if (!row.included) {
      continue;
    }
    const sign = row.groupKind === "liability" ? -1 : 1;
    native.set(row.currency, addMinor(native.get(row.currency) ?? 0, sign * row.nativeMinor));
    equated.set(row.currency, addMinor(equated.get(row.currency) ?? 0, sign * row.baseEquivalentMinor));
  }
  const ranked = [...native.keys()].map((currency) => ({
    currency: currency as CurrencyCode,
    nativeMinor: native.get(currency) ?? 0,
    equated: equated.get(currency) ?? 0,
  }));
  ranked.sort((left, right) => {
    if (left.currency === base) {
      return -1;
    }
    if (right.currency === base) {
      return 1;
    }
    return right.equated - left.equated;
  });
  return ranked.map((row) => ({ currency: row.currency, nativeMinor: row.nativeMinor, baseEquivalentMinor: row.equated }));
}

function rateText(rateE6: number): string {
  const negative = rateE6 < 0;
  const rounded = Math.round(Math.abs(rateE6) / 100);
  const whole = Math.trunc(rounded / 10_000);
  const frac = String(rounded % 10_000).padStart(4, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${negative ? "-" : ""}${whole}.${frac}`;
}

export function fxNoteFor(currencies: readonly CurrencyCode[], base: CurrencyCode, table: CnyPerUnitE6 | null, offline: boolean): string {
  const foreign = [...new Set(currencies.filter((currency) => currency !== base))];
  if (foreign.length === 0) {
    return "";
  }
  if (offline || table === null) {
    return "参考汇率 · 离线估算";
  }
  const parts = foreign.map((currency) => `1 ${currency} ≈ ${rateText(crossRateE6(currency, base, table))} ${base}`);
  return `参考汇率 · ${parts.join(" · ")}`;
}

export function fallbackTable(): CnyPerUnitE6 {
  return FALLBACK_CNY_PER_UNIT_E6;
}
