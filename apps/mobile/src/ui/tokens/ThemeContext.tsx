import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { AppController } from "../../composition/appController";
import { resolveAppTheme, themeById, PERSONAL_THEME_ID, type AppTheme } from "./themes";

const ThemeContext = createContext<AppTheme>(themeById(PERSONAL_THEME_ID));

export function useAppTheme(): AppTheme {
  return useContext(ThemeContext);
}

export function ThemeScope(props: { readonly theme: AppTheme; readonly children: ReactNode }) {
  return <ThemeContext.Provider value={props.theme}>{props.children}</ThemeContext.Provider>;
}

export function useResolvedTheme(controller: AppController, reloadKey: number): AppTheme {
  const [personalThemeId, setPersonal] = useState(PERSONAL_THEME_ID);
  const [companyThemeId, setCompany] = useState("sea_indigo");
  const [companyIndependentTheme, setIndependent] = useState(true);
  useEffect(() => {
    let live = true;
    void controller.readAppearance().then((value) => {
      if (!live || !value.ok) {
        return;
      }
      setPersonal(value.personalThemeId);
      setCompany(value.companyThemeId);
      setIndependent(value.companyIndependentTheme);
    });
    return () => {
      live = false;
    };
  }, [controller, reloadKey]);
  return resolveAppTheme({
    workspaceType: controller.currentWorkspace()?.type ?? "personal",
    personalThemeId,
    companyThemeId,
    companyIndependentTheme,
  });
}
