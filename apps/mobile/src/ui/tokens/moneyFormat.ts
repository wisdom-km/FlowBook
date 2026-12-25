import { minorScale, type CurrencyCode } from "@flowbook/core";

export type MoneySign = "expense" | "income" | "neutral";
export type MoneyAlign = "left" | "center" | "right";
export type MoneySize = "hero" | "metric" | "section" | "body";

const MONEY_FONT: Readonly<Record<MoneySize, number>> = { hero: 36, metric: 20, section: 20, body: 16 };

export function moneyTextAlign(size: MoneySize, align?: MoneyAlign): MoneyAlign {
  return align ?? (size === "hero" ? "center" : "right");
}

export function moneyTextFontSize(size: MoneySize, fontSizeOverride?: number): number {
  return fontSizeOverride ?? MONEY_FONT[size];
}

function grouped(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatAbsMinor(amountMinor: number, currency: CurrencyCode): string {
  const scale = minorScale(currency);
  const abs = amountMinor < 0 ? -amountMinor : amountMinor;
  const digits = String(abs).padStart(scale + 1, "0");
  if (scale === 0) {
    return grouped(digits);
  }
  return `${grouped(digits.slice(0, -scale))}.${digits.slice(-scale)}`;
}

export function formatSignedNumber(amountMinor: number, currency: CurrencyCode, hidden: boolean, sign?: MoneySign): string {
  if (hidden) {
    return "****";
  }
  const prefix = sign === "expense" || (sign !== "income" && amountMinor < 0) ? "-" : sign === "income" ? "+" : "";
  return `${prefix}${formatAbsMinor(amountMinor, currency)}`;
}

export function formatNumberOnly(amountMinor: number, currency: CurrencyCode, hidden: boolean): string {
  return formatSignedNumber(amountMinor, currency, hidden);
}

export function formatDisplayMoney(
  amountMinor: number,
  currency: CurrencyCode,
  hidden: boolean,
  sign?: MoneySign,
): string {
  if (hidden) {
    return "****";
  }
  const prefix = sign === "expense" || (sign !== "income" && amountMinor < 0) ? "-" : sign === "income" ? "+" : "";
  return `${prefix}${formatAbsMinor(amountMinor, currency)} ${currency}`;
}
