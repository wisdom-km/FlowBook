import { joinPath } from "../adapters/storage/pathJoin";
import { readPreferences, writePreferences } from "../adapters/storage/sidecarJson";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { FontPreference } from "../ui/tokens/tokens";
import { COMPANY_THEME_ID, PERSONAL_THEME_ID, themeById } from "../ui/tokens/themes";
import type { AppControllerDeps } from "./appControllerTypes";
import type { UtilityHost } from "./utilityHost";

export type ThinkGear = "low" | "mid" | "high";

export interface AppearanceState {
  readonly ok: true;
  readonly personalThemeId: string;
  readonly companyIndependentTheme: boolean;
  readonly companyThemeId: string;
  readonly thinkGear: ThinkGear;
  readonly fontPreference: FontPreference;
  readonly privacyHidden: boolean;
  readonly biometricLock: boolean;
}

export interface AppearancePatch {
  readonly personalThemeId?: string;
  readonly companyIndependentTheme?: boolean;
  readonly companyThemeId?: string;
  readonly thinkGear?: ThinkGear;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function fontOf(value: unknown): FontPreference {
  return value === "noto_sans_sc" ? "noto_sans_sc" : "system_inter";
}

function gearOf(value: unknown): ThinkGear {
  return value === "mid" || value === "high" ? value : "low";
}

export function appearanceFrom(value: Record<string, unknown>): AppearanceState {
  return {
    ok: true,
    personalThemeId: themeById(typeof value.personalThemeId === "string" ? value.personalThemeId : PERSONAL_THEME_ID).id,
    companyIndependentTheme: value.companyIndependentTheme !== false,
    companyThemeId: themeById(typeof value.companyThemeId === "string" ? value.companyThemeId : COMPANY_THEME_ID).id,
    thinkGear: gearOf(value.thinkGear),
    fontPreference: fontOf(value.fontPreference),
    privacyHidden: value.privacyHidden === true,
    biometricLock: value.biometricLock === true,
  };
}

function preferenceFile(host: UtilityHost): string | null {
  const device = host.deps.device;
  return device === undefined ? null : joinPath(device.filesRoot, "preferences.json");
}

export async function readAppearance(host: UtilityHost): Promise<AppearanceState | ScreenFailure> {
  const file = preferenceFile(host);
  const device = host.deps.device;
  if (file === null || device === undefined) {
    return appearanceFrom({});
  }
  const value = await readPreferences(device.fs, file, { logger: host.deps.logger, requestId: host.deps.requestId() });
  return appearanceFrom(value);
}

export async function saveAppearance(host: UtilityHost, patch: AppearancePatch): Promise<AppearanceState | ScreenFailure> {
  const file = preferenceFile(host);
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (file === null || device === undefined) {
    return fail(requestId, "当前环境没有偏好文件。");
  }
  const current = await readPreferences(device.fs, file, { logger: host.deps.logger, requestId });
  const next = { ...current };
  if (patch.personalThemeId !== undefined) {
    next.personalThemeId = themeById(patch.personalThemeId).id;
  }
  if (patch.companyIndependentTheme !== undefined) {
    next.companyIndependentTheme = patch.companyIndependentTheme;
  }
  if (patch.companyThemeId !== undefined) {
    next.companyThemeId = themeById(patch.companyThemeId).id;
  }
  if (patch.thinkGear !== undefined) {
    next.thinkGear = gearOf(patch.thinkGear);
  }
  await writePreferences(device.fs, file, next);
  return appearanceFrom(next);
}

export async function thinkGearOf(deps: AppControllerDeps): Promise<ThinkGear> {
  const device = deps.device;
  if (device === undefined) {
    return "low";
  }
  const value = await readPreferences(device.fs, joinPath(device.filesRoot, "preferences.json"), {
    logger: deps.logger,
    requestId: deps.requestId(),
  });
  return appearanceFrom(value).thinkGear;
}
