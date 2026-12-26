export const SETTINGS_BADGE = {
  theme: "#007AFF",
  companyTheme: "#5856D6",
  font: "#32ADE6",
  privacy: "#636366",
  biometric: "#34C759",
  chatModel: "#007AFF",
  visionModel: "#AF52DE",
  thinking: "#FF9500",
  backupExport: "#34C759",
  backupRestore: "#007AFF",
  billImport: "#FF9500",
  addCompany: "#5856D6",
  claimImport: "#30B0C7",
  logShare: "#007AFF",
  logPreview: "#8E8E93",
} as const;

export const SETTINGS_BADGE_ICON_COLOR = "#FFFFFF";

export type SettingsBadgeTone = keyof typeof SETTINGS_BADGE;
