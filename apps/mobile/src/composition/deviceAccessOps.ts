import type { BiometricPort } from "../adapters/security/biometricLock";
import type { ShareAndPickPort } from "../adapters/sharing/deviceShare";
import { joinPath } from "../adapters/storage/pathJoin";
import { readPreferences, writePreferences } from "../adapters/storage/sidecarJson";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { BiometricStatus, BillPickView, DoneView } from "../ui/model/utilityModels";
import { exportCalendarRange } from "./toolOps";
import { exportBackup, exportLogs, importClaim, restoreBackup } from "./settingsOps";
import type { UtilityHost } from "./utilityHost";

const ZIP = "application/zip";
const CSV = "text/csv";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function preferencePath(host: UtilityHost): string | null {
  const device = host.deps.device;
  return device === undefined ? null : joinPath(device.filesRoot, "preferences.json");
}

async function readLock(host: UtilityHost): Promise<boolean> {
  const file = preferencePath(host);
  const device = host.deps.device;
  if (file === null || device === undefined) {
    return false;
  }
  const value = await readPreferences(device.fs, file, { logger: host.deps.logger, requestId: host.deps.requestId() });
  return value.biometricLock === true;
}

async function writeLock(host: UtilityHost, enabled: boolean): Promise<void> {
  const file = preferencePath(host);
  const device = host.deps.device;
  if (file === null || device === undefined) {
    return;
  }
  const current = await readPreferences(device.fs, file, { logger: host.deps.logger, requestId: host.deps.requestId() });
  const font = current.fontPreference === "noto_sans_sc" ? "noto_sans_sc" : "system_inter";
  await writePreferences(device.fs, file, {
    ...current,
    fontPreference: font,
    privacyHidden: current.privacyHidden === true,
    biometricLock: enabled,
  });
  host.deps.logger.info("settings_saved", host.deps.requestId(), "mobile.settings", { biometric_lock: enabled });
}

async function probe(port: BiometricPort | undefined): Promise<boolean | null> {
  if (port === undefined) {
    return false;
  }
  try {
    return await port.isAvailable();
  } catch {
    // An unavailable sensor and an interrupted probe are different states.
    return null;
  }
}

export async function readBiometricStatus(host: UtilityHost, unlocked: boolean): Promise<BiometricStatus | ScreenFailure> {
  const requestId = host.deps.requestId();
  if (host.deps.device === undefined) {
    return fail(requestId, "当前环境没有偏好文件。");
  }
  const enabled = await readLock(host);
  const available = await probe(host.deps.device.biometric);
  if (enabled && available === null) return fail(requestId, "暂时无法检查生物识别，请重试。");
  return { ok: true, enabled, available: available === true, locked: enabled && available === true && !unlocked };
}

export async function setBiometricEnabled(host: UtilityHost, enabled: boolean, markUnlocked: (value: boolean) => void): Promise<DoneView | ScreenFailure> {
  const requestId = host.deps.requestId();
  const device = host.deps.device;
  if (device === undefined) {
    return fail(requestId, "当前环境没有偏好文件。");
  }
  if (!enabled) {
    await writeLock(host, false);
    markUnlocked(false);
    return { ok: true, requestId, message: "已关闭生物识别锁。" };
  }
  const available = await probe(device.biometric);
  if (!available || device.biometric === undefined) {
    return fail(requestId, "这台设备没有可用的生物识别，没有开启锁屏。");
  }
  let passed = false;
  try {
    passed = await device.biometric.authenticate("开启 FlowBook 生物识别锁");
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return fail(requestId, `生物识别没有完成（${name}）。没有开启锁屏。`);
  }
  if (!passed) {
    return fail(requestId, "生物识别未通过，没有开启锁屏。");
  }
  await writeLock(host, true);
  markUnlocked(true);
  return { ok: true, requestId, message: "已开启生物识别锁。" };
}

export async function unlockBiometric(host: UtilityHost, markUnlocked: (value: boolean) => void): Promise<DoneView | ScreenFailure> {
  const requestId = host.deps.requestId();
  const device = host.deps.device;
  if (device === undefined) {
    return fail(requestId, "当前环境没有生物识别端口。");
  }
  const enabled = await readLock(host);
  const available = await probe(device.biometric);
  if (enabled && available === null) return fail(requestId, "生物识别暂时不可用，请重试。");
  if (!enabled || !available || device.biometric === undefined) {
    markUnlocked(true);
    return { ok: true, requestId, message: "这台设备没有锁死账本。" };
  }
  let passed = false;
  try {
    passed = await device.biometric.authenticate("打开 FlowBook 账本");
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return fail(requestId, `生物识别没有完成（${name}）。`);
  }
  if (!passed) {
    return fail(requestId, "生物识别未通过。");
  }
  markUnlocked(true);
  return { ok: true, requestId, message: "已解锁。" };
}

async function share(host: UtilityHost, filename: string, mimeType: string, bytes: Uint8Array): Promise<DoneView | ScreenFailure> {
  const requestId = host.deps.requestId();
  const port: ShareAndPickPort | undefined = host.deps.device?.share;
  if (port === undefined) {
    return fail(requestId, "当前环境没有系统分享。");
  }
  try {
    await port.shareBytes(filename, mimeType, bytes);
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return fail(requestId, `系统分享没有完成（${name}）。`);
  }
  return { ok: true, requestId, message: "已交给系统分享。" };
}

async function pick(host: UtilityHost, mimeTypes: readonly string[]): Promise<{ ok: true; bytes: Uint8Array | null } | ScreenFailure> {
  const requestId = host.deps.requestId();
  const port = host.deps.device?.share;
  if (port === undefined) {
    return fail(requestId, "当前环境没有文件选择器。");
  }
  try {
    return { ok: true, bytes: await port.pickFileBytes(mimeTypes) };
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return fail(requestId, `没有读到所选文件（${name}）。`);
  }
}

export function sharePrepared(host: UtilityHost, filename: string, mimeType: string, bytes: Uint8Array): Promise<DoneView | ScreenFailure> {
  return share(host, filename, mimeType, bytes);
}

export async function shareBackupFile(host: UtilityHost): Promise<DoneView | ScreenFailure> {
  const packed = exportBackup(host);
  if (!packed.ok) {
    return packed;
  }
  return share(host, "FlowBook-backup.flowbook", ZIP, packed.bytes);
}

export async function restoreBackupFromFile(host: UtilityHost): Promise<DoneView | ScreenFailure> {
  const picked = await pick(host, [ZIP, "application/octet-stream"]);
  if (!picked.ok) {
    return picked;
  }
  if (picked.bytes === null) {
    return fail(host.deps.requestId(), "没有选择备份文件。");
  }
  return restoreBackup(host, picked.bytes);
}

export async function importClaimFromFile(host: UtilityHost): Promise<DoneView | ScreenFailure> {
  const picked = await pick(host, [ZIP, "application/octet-stream"]);
  if (!picked.ok) {
    return picked;
  }
  if (picked.bytes === null) {
    return fail(host.deps.requestId(), "没有选择报销包。");
  }
  return importClaim(host, picked.bytes);
}

export async function shareLogFile(host: UtilityHost): Promise<DoneView | ScreenFailure> {
  const exported = await exportLogs(host);
  if (!exported.ok) {
    return exported;
  }
  return share(host, "flowbook-logs.txt", "text/plain", new TextEncoder().encode(exported.text));
}

export async function shareCalendarFile(host: UtilityHost, months: 1 | 3): Promise<DoneView | ScreenFailure> {
  const exported = exportCalendarRange(host, months, "ics");
  if (!exported.ok) {
    return exported;
  }
  if (!exported.itemCount) return fail(exported.requestId, "所选范围没有可分享的日程。");
  return share(host, `flowbook-${months}m.ics`, "text/calendar", new TextEncoder().encode(exported.text));
}

export async function pickBillFile(host: UtilityHost): Promise<BillPickView | ScreenFailure> {
  const picked = await pick(host, [CSV, "text/comma-separated-values", XLSX]);
  if (!picked.ok) {
    return picked;
  }
  if (picked.bytes === null) {
    return fail(host.deps.requestId(), "没有选择账单文件。");
  }
  const zip = picked.bytes.length >= 2 && picked.bytes[0] === 0x50 && picked.bytes[1] === 0x4b;
  if (zip) {
    return { ok: true, requestId: host.deps.requestId(), csvText: null, xlsxBytes: picked.bytes };
  }
  return { ok: true, requestId: host.deps.requestId(), csvText: new TextDecoder().decode(picked.bytes), xlsxBytes: null };
}
