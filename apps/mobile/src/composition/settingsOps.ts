import { supportsArkKimiLowReasoning } from "@flowbook/core";
import type { AppLogger, DomainError, ModelProbeSuccess, Result } from "@flowbook/core";
import { exportFlowbook } from "../adapters/backup/flowbookExport";
import { importFlowclaim } from "../adapters/backup/flowclaimArchive";
import { recoverInterruptedRestore } from "../adapters/backup/restoreJournal";
import { restoreFlowbook } from "../adapters/backup/flowbookRestore";
import { loadAiConfig, saveAiConfig } from "../adapters/secrets/aiConfigStore";
import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import { readWorkspaceKeys } from "../adapters/sqlite/workspaceKeys";
import { joinPath } from "../adapters/storage/pathJoin";
import { maskAfterRestore, readPreferences, writePreferences } from "../adapters/storage/sidecarJson";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { AiPublicView, AiSaveInput, AiSaveResult, BytesView, DoneView, LogView, PreferenceInput, PreferenceView } from "../ui/model/utilityModels";
import type { FontPreference } from "../ui/tokens/tokens";
import { gatewayOrNull } from "./aiAvailability";
import { commandOf } from "./controllerSupport";
import { grantWorkspace } from "./onboardingOps";
import type { UtilityHost } from "./utilityHost";

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function fontOf(value: unknown): FontPreference {
  return value === "noto_sans_sc" ? "noto_sans_sc" : "system_inter";
}

function refreshSession(host: UtilityHost): void {
  const db = host.database();
  if (db === null) {
    return;
  }
  for (const key of readWorkspaceKeys(db)) {
    grantWorkspace(host.deps.actor, key.id, key.type);
  }
  const visible = host.workspaces();
  const current = host.current();
  if (current !== null && visible.some((item) => item.id === current.id)) {
    return;
  }
  const next = visible.find((item) => item.type === "personal") ?? visible[0];
  if (next !== undefined) {
    host.setCurrent(next.id);
  }
}

export async function readDualModel(host: UtilityHost): Promise<AiPublicView | ScreenFailure> {
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (device === undefined) {
    return fail(requestId, "当前环境没有密钥端口。");
  }
  const loaded = await loadAiConfig(device.secrets);
  if (!loaded.ok) {
    return fail(requestId, loaded.error.message);
  }
  const config = loaded.value;
  if (config === null) {
    return { ok: true, chatConfigured: false, visionConfigured: false, chatBaseUrl: "", chatModel: "", visionBaseUrl: "", visionModel: "" };
  }
  return {
    ok: true,
    chatConfigured: config.chat.apiKey.trim().length > 0,
    visionConfigured: config.vision.apiKey.trim().length > 0,
    chatBaseUrl: config.chat.baseUrl,
    chatModel: config.chat.model,
    assistantToolMode: config.chat.assistantToolMode ?? "off",
    assistantToolReasoning: config.chat.assistantToolReasoning ?? "default",
    visionBaseUrl: config.vision.baseUrl,
    visionModel: config.vision.model,
  };
}

function keptKey(typed: string, stored: string | undefined): string {
  return typed.trim().length === 0 ? (stored ?? "") : typed;
}

export async function saveDualModel(host: UtilityHost, input: AiSaveInput): Promise<AiSaveResult | ScreenFailure> {
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (device?.testOnly) return fail(requestId, "测试空间不接收密钥或外部数据包，也不导出通用备份。");
  if (device === undefined) {
    return fail(requestId, "当前环境没有密钥端口。");
  }
  const loaded = await loadAiConfig(device.secrets);
  if (!loaded.ok) {
    return fail(requestId, loaded.error.message);
  }
  const prior = loaded.value;
  const chat = { baseUrl: input.chatBaseUrl.trim(), model: input.chatModel.trim(), apiKey: keptKey(input.chatApiKey, prior?.chat.apiKey),
    assistantToolMode: input.assistantToolMode ?? prior?.chat.assistantToolMode };
  const config = {
    chat: {
      ...chat,
      ...(supportsArkKimiLowReasoning(chat) ? { assistantToolReasoning: input.assistantToolReasoning ?? prior?.chat.assistantToolReasoning } : {}),
    },
    vision: { baseUrl: input.visionBaseUrl.trim(), model: input.visionModel.trim(), apiKey: keptKey(input.visionApiKey, prior?.vision.apiKey) },
  };
  if (config.chat.baseUrl.length === 0 || config.chat.model.length === 0 || config.vision.baseUrl.length === 0 || config.vision.model.length === 0) {
    return fail(requestId, "请填写两个模型的地址和模型名。");
  }
  await saveAiConfig(device.secrets, config, host.deps.logger, requestId);
  host.adoptGateway(gatewayOrNull(config, device.openGateway));
  return {
    ok: true,
    requestId,
    message: "已保存模型配置。",
    chatConfigured: config.chat.apiKey.trim().length > 0,
    visionConfigured: config.vision.apiKey.trim().length > 0,
  };
}

export async function readPreferenceStatus(host: UtilityHost): Promise<PreferenceView | ScreenFailure> {
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (device === undefined) {
    return fail(requestId, "当前环境没有偏好文件。");
  }
  const value = await readPreferences(device.fs, joinPath(device.filesRoot, "preferences.json"), { logger: host.deps.logger, requestId });
  return { ok: true, fontPreference: fontOf(value.fontPreference), privacyHidden: value.privacyHidden === true };
}

export async function savePreferenceStatus(host: UtilityHost, input: PreferenceInput): Promise<DoneView | ScreenFailure> {
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (device === undefined) {
    return fail(requestId, "当前环境没有偏好文件。");
  }
  if (input.fontPreference !== "system_inter" && input.fontPreference !== "noto_sans_sc") {
    return fail(requestId, "字体偏好不正确。");
  }
  const current = await readPreferences(device.fs, joinPath(device.filesRoot, "preferences.json"), { logger: host.deps.logger, requestId });
  await writePreferences(device.fs, joinPath(device.filesRoot, "preferences.json"), {
    ...current,
    fontPreference: input.fontPreference,
    privacyHidden: input.privacyHidden,
    biometricLock: current.biometricLock === true,
  });
  host.setPrivacy(input.privacyHidden);
  host.deps.logger.info("settings_saved", requestId, "mobile.settings", {
    font_preference: input.fontPreference,
    privacy_hidden: input.privacyHidden,
  });
  return { ok: true, requestId, message: "已保存偏好。" };
}

export function exportBackup(host: UtilityHost): BytesView | ScreenFailure {
  const device = host.deps.device;
  const db = host.database();
  const requestId = host.deps.requestId();
  if (device?.testOnly) return fail(requestId, "测试空间不接收密钥或外部数据包，也不导出通用备份。");
  if (device === undefined || db === null) {
    return fail(requestId, "当前环境没有备份端口。");
  }
  const packed = exportFlowbook({
    fs: device.fs,
    db,
    dbPath: device.dbPath,
    filesRoot: device.filesRoot,
    nowIso: host.deps.now(),
    requestId,
    logger: host.deps.logger,
    imageCompressor: { compress: (bytes) => bytes },
  });
  if (!packed.ok) {
    return fail(requestId, packed.error.message);
  }
  return { ok: true, requestId, bytes: packed.value.bytes };
}

export function restoreBackup(host: UtilityHost, bytes: Uint8Array, recovery?: { blank?: true; chats?: ReadonlyMap<string,Uint8Array> }): DoneView | ScreenFailure {
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (device?.testOnly) return fail(requestId, "测试空间不接收密钥或外部数据包，也不导出通用备份。");
  if (device === undefined) {
    return fail(requestId, "当前环境没有备份端口。");
  }
  const pack = joinPath(device.filesRoot, "restore-pack.flowbook");
  let closed = false;
  try {
    device.fs.writeBytes(pack, bytes);
    const restored = restoreFlowbook({
      fs: device.fs,
      packagePath: pack,
      dbPath: device.dbPath,
      filesRoot: device.filesRoot,
      snapshotDir: joinPath(device.filesRoot, "snapshots"),
      now: () => new Date(host.deps.now()),
      recoveryFiles: recovery?.chats,
      prepareDatabase: (temp, files) => {
        const opened = device.openAt(temp);
        try {
          assertWorkspacesReadable(opened.db);
          const db = opened.db;
          const check = db.getFirstSync("PRAGMA quick_check");
          if (!check || typeof check !== "object" || !("quick_check" in check) || check.quick_check !== "ok" ||
              db.getAllSync("PRAGMA foreign_key_check").length ||
              (!recovery?.blank && !db.getFirstSync("SELECT 1 FROM workspaces WHERE archived_at IS NULL")) ||
              db.getFirstSync(`SELECT e.id FROM journal_entries e LEFT JOIN journal_lines l ON e.id=l.entry_id
                LEFT JOIN accounts a ON a.id=l.account_id LEFT JOIN workspaces w ON w.id=e.workspace_id GROUP BY e.id
                HAVING COUNT(l.id)<2 OR SUM(CASE WHEN l.direction='debit' THEN l.base_amount_minor ELSE -l.base_amount_minor END)<>0
                  OR MAX(a.id IS NULL OR w.id IS NULL OR a.workspace_id<>e.workspace_id OR a.currency<>l.currency
                    OR typeof(l.amount_minor)<>'integer' OR l.amount_minor NOT BETWEEN 1 AND 9007199254740991
                    OR typeof(l.base_amount_minor)<>'integer' OR l.base_amount_minor NOT BETWEEN 1 AND 9007199254740991
                    OR typeof(l.exchange_rate_e6)<>'integer' OR l.exchange_rate_e6 NOT BETWEEN 1 AND 9007199254740991
                    OR l.direction NOT IN ('debit','credit'))>0
                  OR (MIN(l.currency)=w.base_currency AND MAX(l.currency)=w.base_currency
                    AND MAX(l.amount_minor<>l.base_amount_minor OR l.exchange_rate_e6<>1000000)>0) LIMIT 1`)) {
            throw Error("LedgerIntegrity");
          }
          const paths = new Set(files);
          for (const row of db.getAllSync("SELECT DISTINCT rel_path FROM attachments")) {
            if (!row || typeof row !== "object" || !("rel_path" in row) || typeof row.rel_path !== "string" ||
                !paths.delete(row.rel_path)) throw Error("AttachmentMismatch");
          }
          if (paths.size) throw Error("UnexpectedAttachment");
        } finally {
          opened.close();
        }
      },
      onBeforeSnapshot: () => {
        const db = host.database();
        if (db === null) {
          throw new Error("NoDatabase");
        }
        db.execSync("PRAGMA wal_checkpoint(TRUNCATE);");
      },
      onBeforeReplace: () => {
        host.deps.store.close?.();
        closed = true;
      },
      logger: host.deps.logger,
      requestId,
    });
    const reopen = (): void => {
      recoverInterruptedRestore(device);
      const opened = device.openAt(device.dbPath);
      host.adoptStore(opened.store);
      host.setDatabase(opened.db);
    };
    if (!restored.ok) {
      if (closed) {
        reopen();
      }
      return fail(requestId, restored.error.message);
    }
    reopen();
    if (maskAfterRestore(device.fs, joinPath(device.filesRoot, "preferences.json"))) host.setPrivacy(true);
    refreshSession(host);
    void host.deps.reminderAlarms?.reconcile().catch(() => {
      host.deps.logger.warn("reminder_failed", requestId, "mobile.reminder", { reason_code: "schedule_unavailable" });
    });
    return { ok: true, requestId, message: "已按备份恢复账本。" };
  } catch {
    host.deps.logger.warn("backup_failed",requestId,"mobile.settings",{reason_code:"restore_io"});
    return fail(requestId,"恢复文件读写失败，请检查存储空间与安全快照。");
  } finally {
    try { device.fs.remove(pack); }
    catch { host.deps.logger.warn("backup_failed",requestId,"mobile.settings",{reason_code:"temp_cleanup"}); }
  }
}

function assertWorkspacesReadable(db: SqlExecutor): void {
  const row = db.getFirstSync("SELECT COUNT(*) AS n FROM workspaces");
  const count = typeof row === "object" && row !== null && "n" in row ? row.n : null;
  if (typeof count !== "number" && typeof count !== "bigint") {
    const error = new Error("workspaces");
    error.name = "WorkspacesUnreadable";
    throw error;
  }
}

export function importClaim(host: UtilityHost, bytes: Uint8Array): DoneView | ScreenFailure {
  const workspace = host.current();
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (device?.testOnly) return fail(requestId, "测试空间不接收密钥或外部数据包，也不导出通用备份。");
  if (workspace === null || device === undefined) {
    return fail(requestId, "还没有账本。");
  }
  if (workspace.type !== "company") {
    return fail(requestId, "报销包只能导入公司账本。");
  }
  const imported = importFlowclaim({
    store: host.deps.store,
    ctx: commandOf(host.deps.actor, host.deps.logger, requestId, host.deps.now()),
    fs: device.fs,
    packageBytes: bytes,
    filesRoot: device.filesRoot,
    workspaceId: workspace.id,
  });
  if (!imported.ok) {
    return fail(requestId, imported.error.message);
  }
  return { ok: true, requestId, message: "已导入报销包，等待审核。" };
}

export function formatModelProbe(result: Result<ModelProbeSuccess, DomainError>, requestId: string): string {
  if (result.ok) {
    return `连通成功 · ${result.value.durationMs} ms`;
  }
  const raw = result.error.message;
  if (raw.startsWith("http:")) {
    return `连通失败（HTTP ${raw.slice(5)}）· ${requestId}`;
  }
  if (raw === "timeout") {
    return `连通失败（超时）· ${requestId}`;
  }
  return `连通失败（网络错误）· ${requestId}`;
}

export async function testModelConnection(
  host: UtilityHost,
  role: "chat" | "vision",
  draft: AiSaveInput,
): Promise<{ readonly ok: true; readonly requestId: string; readonly message: string } | ScreenFailure> {
  const device = host.deps.device;
  const requestId = host.deps.requestId();
  if (device === undefined) {
    return fail(requestId, "当前环境没有模型端口。");
  }
  const loaded = await loadAiConfig(device.secrets);
  if (!loaded.ok) {
    return fail(requestId, loaded.error.message);
  }
  const prior = loaded.value;
  const baseUrl = (role === "chat" ? draft.chatBaseUrl : draft.visionBaseUrl).trim();
  const model = (role === "chat" ? draft.chatModel : draft.visionModel).trim();
  const storedKey = role === "chat" ? prior?.chat.apiKey : prior?.vision.apiKey;
  const apiKey = keptKey(role === "chat" ? draft.chatApiKey : draft.visionApiKey, storedKey);
  if (baseUrl.length === 0 || model.length === 0 || apiKey.length === 0) {
    return fail(requestId, `请先填写地址、模型名，或保存密钥。 ${requestId}`);
  }
  const endpoint = { baseUrl, model, apiKey };
  const other = role === "chat" ? (prior?.vision ?? endpoint) : (prior?.chat ?? endpoint);
  const gateway = device.openGateway({
    chat: role === "chat" ? endpoint : other,
    vision: role === "vision" ? endpoint : other,
  });
  const result = await gateway.testModelConnection({ requestId, role, baseUrl, model, apiKey });
  const message = formatModelProbe(result, requestId);
  if (!result.ok) {
    return fail(requestId, message);
  }
  return { ok: true, requestId, message };
}

export async function exportLogs(host: UtilityHost): Promise<LogView | ScreenFailure> {
  const requestId = host.deps.requestId();
  const logger = host.deps.logger as AppLogger & { exportMergedLogs?: (id: string) => Promise<string> };
  if (typeof logger.exportMergedLogs !== "function") {
    return fail(requestId, "当前日志不能导出。");
  }
  const text = await logger.exportMergedLogs(requestId);
  return { ok: true, requestId, text };
}
