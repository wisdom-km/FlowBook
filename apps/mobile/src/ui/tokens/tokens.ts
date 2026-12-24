import { formatMinor, type CurrencyCode } from "@flowbook/core";

export const color = {
  canvas: "#F5F6F8",
  surface: "#FFFFFF",
  border: "#E5E7EB",
  ink: "#111827",
  inkMuted: "#4B5563",
  inkSubtle: "#9CA3AF",
  personalPrimary: "#0F766E",
  personalWash: "#E6F4F1",
  personalInk: "#0B524C",
  companyPrimary: "#1E3A8A",
  companyWash: "#E8EEFA",
  companyGoldBg: "#FEF3C7",
  companyGoldInk: "#B45309",
  danger: "#C43C2D",
  dangerWash: "#FCEAE7",
  warning: "#C66A12",
  warningWash: "#FDF1E2",
  info: "#1D4ED8",
  infoWash: "#E8F1FC",
  success: "#2E7D32",
  successWash: "#E9F4EA",
} as const;

export const radius = {
  card: 16,
  bubble: 16,
  thumb: 12,
  calendarDay: 12,
  sheetTop: 24,
  button: 14,
  pill: 999,
} as const;

export const typeRole = {
  emphasis: "700",
} as const;

export const tabularNums: "tabular-nums"[] = ["tabular-nums"];

export const MIN_TOUCH_TARGET = 44;
export const BUTTON_MIN_HEIGHT = 48;
export const ICON_STROKE = 1.75;
export const BADGE_SIZE = 32;
export const HIDDEN_AMOUNT = "****";

export type FontPreference = "system_inter" | "noto_sans_sc";
export const DEFAULT_FONT_PREFERENCE: FontPreference = "system_inter";

export const OPEN_FONT = {
  inter: "Inter",
  interBold: "Inter-Bold",
} as const;

const FONT_FAMILY: Record<FontPreference, string | undefined> = {
  system_inter: OPEN_FONT.inter,
  noto_sans_sc: undefined,
};

export function fontFamilyFor(preference: FontPreference): string | undefined {
  return FONT_FAMILY[preference];
}

export function moneyFontFamily(): string {
  return OPEN_FONT.interBold;
}

export type WorkspaceKind = "personal" | "company";

export interface WorkspaceTheme {
  readonly primary: string;
  readonly wash: string;
  readonly ink: string;
  readonly goldBg: string | null;
  readonly goldInk: string | null;
}

export function workspaceTheme(kind: WorkspaceKind): WorkspaceTheme {
  if (kind === "company") {
    return {
      primary: color.companyPrimary,
      wash: color.companyWash,
      ink: color.companyPrimary,
      goldBg: color.companyGoldBg,
      goldInk: color.companyGoldInk,
    };
  }
  return {
    primary: color.personalPrimary,
    wash: color.personalWash,
    ink: color.personalInk,
    goldBg: null,
    goldInk: null,
  };
}

const BANK_TONES = [
  color.personalPrimary,
  color.companyPrimary,
  color.info,
  color.success,
  color.warning,
  color.danger,
] as const;

export function bankTone(code: string | null): string {
  if (code === null || code.trim().length === 0) {
    return color.inkMuted;
  }
  let hash = 0;
  for (const char of code) {
    hash += char.charCodeAt(0);
  }
  return BANK_TONES[hash % BANK_TONES.length] ?? color.inkMuted;
}

export function bankMark(code: string | null): string {
  if (code === null) {
    return "户";
  }
  const compact = code.replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, "");
  const mark = compact.slice(0, 2);
  return mark.length === 0 ? "户" : mark.toUpperCase();
}

export type SemanticTone = "danger" | "warning" | "info" | "success";

export function semanticTone(tone: SemanticTone): { readonly ink: string; readonly wash: string } {
  if (tone === "danger") {
    return { ink: color.danger, wash: color.dangerWash };
  }
  if (tone === "warning") {
    return { ink: color.warning, wash: color.warningWash };
  }
  if (tone === "info") {
    return { ink: color.info, wash: color.infoWash };
  }
  return { ink: color.success, wash: color.successWash };
}

export function moneyLabel(amountMinor: number, currency: CurrencyCode, hidden: boolean): string {
  if (hidden) {
    return HIDDEN_AMOUNT;
  }
  return formatMinor(amountMinor, currency);
}
