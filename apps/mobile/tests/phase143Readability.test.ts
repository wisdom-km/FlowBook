import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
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
