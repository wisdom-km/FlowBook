import { expect, it } from "vitest";
import { chatSurface } from "../src/ui/tokens/chatSurface";
import { APP_THEMES, resolveAppTheme, workspaceShellTheme } from "../src/ui/tokens/themes";

it("uses the same white and gray root surfaces for each saved theme while retaining its accents", () => {
  for (const saved of APP_THEMES) {
    const visible = workspaceShellTheme(saved);
    expect(visible).toMatchObject({
      id: saved.id, primary: saved.primary, wash: saved.wash, sidebar: saved.sidebar,
      dock: chatSurface.white, card: chatSurface.white, canvas: chatSurface.canvas,
    });
  }
});

it("keeps default personal and company accents distinguishable on the shared surfaces", () => {
  const input = { personalThemeId: "mint_teal", companyThemeId: "sea_indigo", companyIndependentTheme: true };
  const personal = workspaceShellTheme(resolveAppTheme({ ...input, workspaceType: "personal" }));
  const company = workspaceShellTheme(resolveAppTheme({ ...input, workspaceType: "company" }));
  expect(company.primary).not.toBe(personal.primary);
  expect(company.canvas).toBe(personal.canvas);
});
