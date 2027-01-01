import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { chatSurface } from "../src/ui/tokens/chatSurface";
import { APP_THEMES } from "../src/ui/tokens/themes";

function luminance(hex: string): number {
  return [.2126, .7152, .0722].reduce((total, weight, index) => {
    const component = Number.parseInt(hex.slice(index * 2 + 1, index * 2 + 3), 16) / 255;
    return total + weight * (component <= .04045 ? component / 12.92 : ((component + .055) / 1.055) ** 2.4);
  }, 0);
}
it("raises all ten dock label contrasts and keeps selected state semantics", () => {
  const tab = readFileSync("src/ui/components/FlowTabBar.tsx", "utf8");
  expect(tab).not.toContain("theme.inkSubtle");
  expect(tab).toContain("selected: active");
  expect(APP_THEMES).toHaveLength(10);
  for (const theme of APP_THEMES) {
    expect((luminance(theme.dock) + .05) / (luminance("#435268") + .05), theme.id).toBeGreaterThan(4.5);
  }
});

it("shows the direction, date and effective account for each draft before posting", () => {
  const sheet = readFileSync("src/ui/screens/AiBatchConfirmSheet.tsx", "utf8");
  for (const term of ["收支方向", "draft.txDate", "accountLabel", "仅补齐未指定账户"]) expect(sheet).toContain(term);
});

it("shows company bank income in original major units, without invoice tax fields", () => {
  const confirm = readFileSync("src/ui/screens/AiConfirmInvoiceScreen.tsx", "utf8");
  expect(confirm).toContain('kind === "personal" || draft.direction === "income"');
  expect(confirm).toContain("交易金额待核对");
});

it("keeps confirmation labels visible and readable after entry in all ten themes", () => {
  const confirm = readFileSync("src/ui/screens/AiConfirmInvoiceScreen.tsx", "utf8");
  expect(confirm).toContain("accessibilityLabel={label}");
  expect(confirm).toContain('label="交易日期（YYYY-MM-DD）"');
  expect(confirm).toContain("placeholderTextColor={chatSurface.muted}");
  expect(confirm).not.toContain("placeholderTextColor={theme.inkSubtle}");
  for (const theme of APP_THEMES) {
    for (const [front, back] of [[chatSurface.muted, theme.canvas], [theme.ink, theme.canvas]] as const) {
      const a = luminance(front) + .05;
      const b = luminance(back) + .05;
      expect(Math.max(a,b) / Math.min(a,b), theme.id).toBeGreaterThanOrEqual(4.5);
    }
  }
});
