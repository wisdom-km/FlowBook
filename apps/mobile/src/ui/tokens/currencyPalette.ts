import type { CurrencyCode } from "@flowbook/core";

export interface CurrencyMark {
  readonly bg: string;
  readonly ink: string;
  readonly glyph: string;
  readonly zh: string;
}

const MARKS: Readonly<Record<CurrencyCode, CurrencyMark>> = {
  CNY: { bg: "#C93B2B", ink: "#FFFFFF", glyph: "¥", zh: "人民币" },
  HKD: { bg: "#2563EB", ink: "#FFFFFF", glyph: "港", zh: "港币" },
  USD: { bg: "#15803D", ink: "#FFFFFF", glyph: "$", zh: "美元" },
  EUR: { bg: "#4338CA", ink: "#FFFFFF", glyph: "€", zh: "欧元" },
  GBP: { bg: "#7E22CE", ink: "#FFFFFF", glyph: "£", zh: "英镑" },
  SGD: { bg: "#0E7490", ink: "#FFFFFF", glyph: "S$", zh: "新币" },
  JPY: { bg: "#B45309", ink: "#FFFFFF", glyph: "円", zh: "日元" },
};

const UNKNOWN: CurrencyMark = { bg: "#334155", ink: "#FFFFFF", glyph: "?", zh: "其他" };

export function currencyMarkOf(code: string): CurrencyMark {
  if (Object.prototype.hasOwnProperty.call(MARKS, code)) {
    return MARKS[code as CurrencyCode];
  }
  const glyph = Array.from(code)[0] ?? "?";
  return { ...UNKNOWN, glyph };
}
