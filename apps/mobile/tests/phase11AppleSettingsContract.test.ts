import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SETTINGS_BADGE, SETTINGS_BADGE_ICON_COLOR } from "../src/ui/tokens/settingsPalette";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UI = path.join(HERE, "..", "src", "ui");
const HEX = /#[0-9A-Fa-f]{3,8}\b/;
const ICONS = [
  "Palette", "Building", "Type", "EyeOff", "ScanFace", "MessageSquare", "ScanLine", "Sparkles",
  "Upload", "Download", "FileSpreadsheet", "Briefcase", "FileInput", "Share2", "FileText",
  "ChevronRight", "ChevronDown", "ChevronUp",
];

function source(rel: string): string {
  return readFileSync(path.join(HERE, "..", rel), "utf8");
}

function uiFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (name === "tokens") {
        continue;
      }
      found.push(...uiFiles(abs));
      continue;
    }
    if (name.endsWith(".ts") || name.endsWith(".tsx")) {
      found.push(abs);
    }
  }
  return found;
}

describe("phase 11 apple settings", () => {
  it("keeps the fifteen badge colors inside the token file", () => {
    const tones = Object.keys(SETTINGS_BADGE);
    expect(tones).toEqual([
      "theme", "companyTheme", "font", "privacy", "biometric", "chatModel", "visionModel", "thinking",
      "backupExport", "backupRestore", "billImport", "addCompany", "claimImport", "logShare", "logPreview",
    ]);
    for (const tone of tones) {
      expect(SETTINGS_BADGE[tone as keyof typeof SETTINGS_BADGE]).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(SETTINGS_BADGE_ICON_COLOR).toBe("#FFFFFF");
    const outside = uiFiles(UI).filter((file) => HEX.test(readFileSync(file, "utf8")));
    expect(outside).toEqual([]);
  });

  it("builds rounded settings rows with an inset divider and a 44dp hit area", () => {
    const group = source("src/ui/components/SettingsGroup.tsx");
    expect(group).toContain("borderRadius: 20");
    expect(group).toContain("marginLeft: 56");
    expect(group).toContain("width: 28");
    expect(group).toContain("height: 28");
    expect(group).toContain("borderRadius: 7");
    expect(group).toContain("MIN_TOUCH_TARGET");
    const diagnostics = source("src/ui/screens/SettingsDiagnosticsScreen.tsx");
    expect(diagnostics).toContain("<ScreenTopBar");
    expect(diagnostics).not.toContain("PrimaryButton");
    expect(diagnostics).toContain("分享诊断日志");
    expect(diagnostics).toContain("最近 3 条日志");
    for (const rel of ["src/ui/screens/SettingsThemeBlock.tsx", "src/ui/screens/SettingsModelBlock.tsx"]) {
      const text = source(rel);
      expect(text).toContain("SettingsCard");
      expect(text).toContain("SettingsRow");
      expect(text).toContain("SettingsSectionHeader");
      expect(text).toContain("SettingsSectionFooter");
    }
    const used = new Set<string>();
    for (const rel of [
      "src/ui/components/SettingsGroup.tsx",
      "src/ui/screens/SettingsThemeBlock.tsx",
      "src/ui/screens/SettingsModelBlock.tsx",
      "src/ui/screens/SettingsDiagnosticsScreen.tsx",
    ]) {
      for (const block of source(rel).matchAll(/import \{([^}]+)\} from "lucide-react-native"/g)) {
        for (const name of (block[1] ?? "").split(",")) {
          const cleaned = name.trim();
          if (cleaned.length === 0 || cleaned.startsWith("type ")) {
            continue;
          }
          used.add(cleaned);
        }
      }
    }
    expect([...used].filter((name) => !ICONS.includes(name))).toEqual([]);
    expect(ICONS.filter((name) => !used.has(name))).toEqual([]);
  });
});
