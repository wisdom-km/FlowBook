import { cleanupRestoreStaging, recoverInterruptedRestore } from "../adapters/backup/restoreJournal";
import { fetch as expoFetch } from "expo/fetch";
import { openAndroidReminders } from "../adapters/reminders/androidReminders";
import { APP_VERSION, createAiRateLimiter, type ActorContext, type AiGatewayPort, type AiRateLimiter, type AppLogger } from "@flowbook/core";
import { createOpenAiGateway } from "../adapters/ai/openAiGateway";
import { createReceiptPicker } from "../adapters/media/receiptPicker";
import { createAndroidPdfAdapter } from "../adapters/pdf/androidPdfAdapter";
import { createFxRateService } from "../adapters/fx/fxRateService";
import { installGlobalErrorCapture } from "../adapters/logging/globalErrorCapture";
import { RollingFileLogger } from "../adapters/logging/rollingFileLogger";
import { testKimi } from "./testKimi";
import { loadAiConfig, readChatEndpoint } from "../adapters/secrets/aiConfigStore";
import { createExpoSecretStore } from "../adapters/secrets/expoSecretStore";
import { createExpoBiometric } from "../adapters/security/biometricLock";
import { createExpoShareAndPick } from "../adapters/sharing/deviceShare";
import { openExpoSqlExecutor } from "../adapters/sqlite/expoSqlDriver";
import { openSqliteLedgerStore } from "../adapters/sqlite/sqliteLedgerStore";
import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import { createChatWorkspaceStore } from "../state/chatWorkspaceStore";
import { gatewayOrNull } from "./aiAvailability";
import { createAppController, type AppController } from "./appController";
import { createDeviceFilePort, deviceDatabasePath, deviceFilesRoot, deviceLogsDir, deviceTestPaths } from "./deviceFilePort";
import { initializeTestData, openTestDataService, type TestDataService } from "../adapters/sqlite/testData";
import { fenceTestDatabase, fenceTestFiles, testGateway, testSecrets, testSettlementFx } from "./testSpacePorts";
import { createIdGenerator } from "./idGenerator";

export type AppSpace = "main" | "test";
export interface AppGraph {
  readonly testData?: TestDataService;
  readonly dispose: () => void;
  readonly controller: AppController;
  readonly logger: AppLogger;
  readonly attachErrorCapture: (platform: string) => () => void;
}

function workspaceIds(db: SqlExecutor): readonly string[] {
  const rows = db.getAllSync("SELECT id FROM workspaces");
  const ids: string[] = [];
  for (const row of rows) {
    if (typeof row === "object" && row !== null && "id" in row) {
      const id = row.id;
      if (typeof id === "string") {
        ids.push(id);
      }
    }
  }
  return ids;
}

function bootFailure(requestId: string, name: string): Error {
  const error = new Error(requestId);
  error.name = name;
  return error;
}

const assistantStreamFetch: import("../adapters/ai/openAiGateway").GatewayFetch =
  (url, init) => expoFetch(url, { ...init, headers: { ...init.headers }, redirect: "error" });

async function openGateway(logger: AppLogger, requestId: string, rateGate: AiRateLimiter, diagnostics: boolean): Promise<AiGatewayPort | null> {
  try {
    const loaded = await loadAiConfig(createExpoSecretStore());
    if (!loaded.ok) {
      logger.warn("ai_request_failed", requestId, "mobile.ai", { drop: "invalid_body" });
      return null;
    }
    return gatewayOrNull(loaded.value, (config) =>
      createOpenAiGateway({ chat: config.chat, vision: config.vision, logger, rateGate, assistantStreamFetch, assistantProvider: { diagnostics } }),
    );
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    logger.warn("ai_request_failed", requestId, "mobile.ai", { drop: "offline", reason_code: name });
    return null;
  }
}

export async function createAppGraph(space: AppSpace = "main", options?: { readonly liveTest?: boolean; readonly assistantTiming?: boolean }): Promise<AppGraph> {
  const nextRequestId = createIdGenerator("req", () => Date.now());
  const nextErrorId = createIdGenerator("err", () => Date.now());
  const nextEntryId = createIdGenerator("ent", () => Date.now());
  const rateGate = createAiRateLimiter();
  const requestId = nextRequestId();
  const rawFs = createDeviceFilePort();
  const testPaths = space === "test" ? deviceTestPaths() : undefined;
  let rawDb: SqlExecutor | undefined;
  let live = true;
  const logger = new RollingFileLogger({
    fs: rawFs,
    logsDir: testPaths?.logs ?? deviceLogsDir(),
    now: () => new Date(),
  });
  try {
    const dbPath = testPaths?.database ?? deviceDatabasePath("flowbook.db");
    if (!testPaths) {
      try { cleanupRestoreStaging({ fs: rawFs, filesRoot: deviceFilesRoot() }); }
      catch { logger.warn("backup_failed", requestId, "mobile.backup", { reason_code: "temp_cleanup" }); }
    }
    if (!testPaths && recoverInterruptedRestore({fs:rawFs,filesRoot:deviceFilesRoot(),dbPath})) {
      logger.warn("backup_recovered",requestId,"mobile.backup",{reason_code:"interrupted_restore"});
    }
    rawDb = openExpoSqlExecutor(testPaths ? dbPath : "flowbook.db");
    const rawStore = openSqliteLedgerStore(rawDb);
    let closeStore = () => rawStore.close();
    const secrets = testPaths ? testSecrets : createExpoSecretStore();
    const actor: ActorContext = {
      userId: "device-owner",
      role: "owner",
      authorizedWorkspaceIds: workspaceIds(rawDb),
    };
    const ids = { entryId: nextEntryId, requestId: nextRequestId, now: () => new Date().toISOString() };
    const testData = testPaths ? (() => {
      initializeTestData(rawDb);
      return openTestDataService(rawDb, { ...ids, store: rawStore, actor, logger }, testPaths.root,
        { ...rawFs, removeDirectory: testPaths.removeDirectory });
    })() : undefined;
    const active = () => live && (testData?.active() ?? true);
    const db = testData ? fenceTestDatabase(rawDb, active) : rawDb;
    const store = testData ? openSqliteLedgerStore(db) : rawStore;
    const fs = testData ? fenceTestFiles(rawFs, testData.filesRoot, active) : {
      ...rawFs,
      writeBytes(path: string, data: Uint8Array) {
        if (!live) throw Error("ClosedSpace");
        rawFs.writeBytes(path, data);
      },
    };
    const filesRoot = testData?.filesRoot ?? deviceFilesRoot();
    const assistantTiming = !testPaths && options?.assistantTiming === true;
    const gateway = testPaths
      ? options?.liveTest
        ? testKimi(await readChatEndpoint(createExpoSecretStore()), active, assistantStreamFetch, { logger, rateGate })
        : testGateway
      : await openGateway(logger, requestId, rateGate, assistantTiming);
    const controller = createAppController({
      store,
      logger,
      gateway,
      assistantTiming,
      fx: testPaths ? testSettlementFx : createFxRateService({
        store,
        actor,
        logger,
        fetchFn: (url, signal) => globalThis.fetch(url, signal === undefined ? undefined : { signal }),
        failureCooldownMs: 300_000,
      }),
      chat: createChatWorkspaceStore(),
      actor,
      now: () => new Date().toISOString(),
      requestId: nextRequestId,
      reminderAlarms: openAndroidReminders(space),
      entryId: nextEntryId,
      ...(testPaths ? {} : { receiptPicker: createReceiptPicker(), pdfPort: createAndroidPdfAdapter() }),
      device: {
        fs,
        db,
        dbPath,
        filesRoot,
        secrets,
        testOnly: testPaths !== undefined,
        openGateway: (config) => testPaths ? testGateway : createOpenAiGateway({ chat: config.chat, vision: config.vision, logger, rateGate, assistantStreamFetch, assistantProvider: { diagnostics: assistantTiming } }),
        ...(testPaths ? {} : { biometric: createExpoBiometric(), share: createExpoShareAndPick() }),
        openAt: (targetPath) => {
          if (testPaths) throw new Error("TestSpaceRestoreDisabled");
          const next = openExpoSqlExecutor(targetPath);
          try {
            const reopened = openSqliteLedgerStore(next);
            if (targetPath === dbPath) closeStore = () => reopened.close();
            return { store: reopened, db: next, close: () => reopened.close() };
          } catch (error) {
            next.closeSync();
            throw error;
          }
        },
      },
    });
    // Apply this space's stored default before the first screen can render.
    const preferences = await controller.readPreferenceStatus();
    controller.setPrivacyHidden(!preferences.ok || preferences.privacyHidden);
    if (testPaths && controller.workspaceCount() === 0) {
      const seeded = controller.completeColdStart({ personalName: "测试个人账本", companyName: null,
        baseCurrency: "CNY", presetCodes: ["wechat-balance"] });
      if (!seeded.ok) throw new Error("TestSpaceOnboardingFailed");
    }
    const attachErrorCapture = (platform: string): (() => void) => installGlobalErrorCapture({
      logger,
      platform,
      appVersion: APP_VERSION,
      makeRequestId: nextErrorId,
    });
    return { controller, logger, attachErrorCapture, testData, dispose: () => {
      if (!live) return;
      live = false;
      closeStore();
    } };
  } catch (error) {
    rawDb?.closeSync();
    const name = error instanceof Error ? error.name : "Error";
    logger.error("ui_render_failed", requestId, "mobile.ui", { reason_code: name });
    throw bootFailure(requestId, "BootFailure");
  }
}

export type { AppController };

export type { TestDataService };
