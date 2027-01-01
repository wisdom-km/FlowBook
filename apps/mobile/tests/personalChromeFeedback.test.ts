import { expect, it } from "vitest";
import { APP_THEMES, personalWorkspaceTheme } from "../src/ui/tokens/themes";
import { chatSurface } from "../src/ui/tokens/chatSurface";

function luminance(color: string) {
  const channels = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return channels[0]! * .2126 + channels[1]! * .7152 + channels[2]! * .0722;
}

it("uses the same chrome at both edges with readable personal theme text", () => {
  for (const saved of APP_THEMES) {
    const theme = personalWorkspaceTheme(saved);
    expect(theme.chrome).toBe(theme.dock);
    expect(theme.chrome).not.toBe(theme.canvas);
    expect((luminance(theme.onPrimary)+.05)/(luminance(theme.dockActive!)+.05)).toBeGreaterThanOrEqual(4.5);
    expect(theme.card).toBe(chatSurface.white);
    for (const ink of [theme.ink, theme.dockActive!, chatSurface.muted]) {
      expect((luminance(theme.chrome!) + .05) / (luminance(ink) + .05)).toBeGreaterThanOrEqual(4.5);
    }
  }
});
