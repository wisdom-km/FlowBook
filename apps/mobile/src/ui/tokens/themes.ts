import { chatSurface } from "./chatSurface";

export interface AppTheme {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly dock: string;
  readonly chrome?: string;
  readonly dockActive?: string;
  readonly sidebar: string;
  readonly canvas: string;
  readonly card: string;
  readonly surfaceSubtle: string;
  readonly border: string;
  readonly primary: string;
  readonly onPrimary: "#FFFFFF";
  readonly wash: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly inkSubtle: string;
}

const WHITE = "#FFFFFF" as const;

function theme(
  id: string,
  name: string,
  tag: string,
  dock: string,
  sidebar: string,
  canvas: string,
  card: string,
  surfaceSubtle: string,
  border: string,
  primary: string,
  wash: string,
  ink: string,
  inkMuted: string,
  inkSubtle: string,
): AppTheme {
  return { id, name, tag, dock, sidebar, canvas, card, surfaceSubtle, border, primary, onPrimary: WHITE, wash, ink, inkMuted, inkSubtle };
}

export const APP_THEMES: readonly AppTheme[] = [
  theme("warm_paper", "暖纸焦糖", "留期风", "#E8DDCC", "#EFE6D8", "#F4EDE1", "#FCF9F2", "#F1E9DC", "#D7C9B4", "#8C4A2F", "#EFE1D6", "#1F1A16", "#6B5E53", "#8A7B6E"),
  theme("mint_teal", "清泉淡青", "个人默认", "#D5E9E4", "#E1F0EC", "#EBF5F2", "#F7FCFB", "#E4F2EE", "#BEDAD3", "#0F766E", "#DCF0EB", "#132220", "#4E6662", "#7A928E"),
  theme("sky_blue", "晴空淡蓝", "", "#D4E5F9", "#E0EEFB", "#EBF3FD", "#F7FAFF", "#E3EEFC", "#BDDAF5", "#1D5FD6", "#DCEBFC", "#131E30", "#4C6078", "#7A90A8"),
  theme("sage_green", "薄荷淡绿", "", "#D4EBD9", "#E1F2E5", "#ECF7EE", "#F7FCF8", "#E4F3E7", "#BCDEC3", "#1F7547", "#DCF1E2", "#14231A", "#4E6656", "#7A9282"),
  theme("cloud_gray", "初雪云灰", "", "#DFE3E9", "#E8EBF0", "#F0F2F5", "#F9FAFB", "#E9ECEF", "#CBD2DC", "#2C3B52", "#E4E8EE", "#151B24", "#516070", "#8492A2"),
  theme("peach_rose", "暖杏桃粉", "", "#F3DCE0", "#F7E6E9", "#FBF0F2", "#FFF8F9", "#F8E9EC", "#E7C4CB", "#BA3B58", "#F9E2E7", "#29161B", "#7A4E58", "#A8848C"),
  theme("dawn_amber", "晨曦淡黄", "", "#EFE4C4", "#F4ECD4", "#F9F4E3", "#FFFDF5", "#F6EFDA", "#DFD0A4", "#995E0E", "#F6EBD0", "#261E11", "#6E5C3A", "#9A8660"),
  theme("mist_lilac", "雾岚淡紫", "", "#E4DCF5", "#ECE6F8", "#F3EFFB", "#FAF8FE", "#EEE8FA", "#CFC3EA", "#6344A8", "#E9E2F8", "#1D172B", "#64587A", "#9084A6"),
  theme("sea_indigo", "海盐靛青", "公司默认", "#D3DFEE", "#DFE9F5", "#E9F0F8", "#F6F9FD", "#E2EBF6", "#BCCCE3", "#1E3A8A", "#DCE6F5", "#121C30", "#4A5A74", "#7E8CA4"),
  theme("olive_sage", "橄榄鼠尾草", "", "#DCE4D2", "#E5ECDD", "#EEF3E8", "#F8FBF5", "#E7EFE0", "#C5D2B7", "#4D6633", "#E3ECD9", "#1A2214", "#55664A", "#849276"),
];

export const PERSONAL_THEME_ID = "mint_teal";
export const COMPANY_THEME_ID = "sea_indigo";

export const calendarPaint = {
  overdueWash: "#FDE8E6",
  overdueInk: "#E02D24",
  dueWash: "#FFF0DC",
  dueInk: "#E56200",
  planWash: "#E8F2FF",
  planInk: "#1677FF",
  success: "#2E7D32",
  successWash: "#E9F4EA",
  danger: "#C43C2D",
  companyGoldBg: "#FEF3C7",
  companyGoldInk: "#B45309",
  scrim: "rgba(19, 34, 32, 0.18)",
  logoGround: "#E4EFEC",
  logoInk: "#0F766E",
  logoPaper: "#F2F7F6",
} as const;

export function themeById(id: string): AppTheme {
  return APP_THEMES.find((item) => item.id === id) ?? APP_THEMES[1] ?? APP_THEMES[0]!;
}

export function resolveAppTheme(input: {
  readonly workspaceType: "personal" | "company";
  readonly personalThemeId: string;
  readonly companyThemeId: string;
  readonly companyIndependentTheme: boolean;
}): AppTheme {
  if (input.workspaceType === "company" && input.companyIndependentTheme) {
    return themeById(input.companyThemeId);
  }
  return themeById(input.personalThemeId);
}

export function surfacesDiffer(item: AppTheme): boolean {
  const row = [item.dock, item.sidebar, item.canvas, item.card];
  return new Set(row).size === row.length;
}


export function workspaceShellTheme(saved: AppTheme): AppTheme {
  return { ...saved, dock: chatSurface.white, canvas: chatSurface.canvas, card: chatSurface.white };
}


export function personalWorkspaceTheme(saved: AppTheme): AppTheme {
  const dockActive = "#" + [1, 3, 5].map(offset =>
    Math.round(Number.parseInt(saved.primary.slice(offset, offset + 2), 16) * 0.75).toString(16).padStart(2, "0"),
  ).join("");
  return { ...workspaceShellTheme(saved), chrome: saved.dock, dock: saved.dock, dockActive };
}
