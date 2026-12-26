import { APP_VERSION, createAiRateLimiter, type ActorContext, type AiGatewayPort, type AiRateLimiter, type AppLogger } from "@flowbook/core";
import { createOpenAiGateway } from "../adapters/ai/openAiGateway";
import { createReceiptPicker } from "../adapters/media/receiptPicker";
import { createAndroidPdfAdapter } from "../adapters/pdf/androidPdfAdapter";
import { createFxRateService } from "../adapters/fx/fxRateService";
import { installGlobalErrorCapture } from "../adapters/logging/globalErrorCapture";
import { RollingFileLogger } from "../adapters/logging/rollingFileLogger";
import { loadAiConfig } from "../adapters/secrets/aiConfigStore";
import { createExpoSecretStore } from "../adapters/secrets/expoSecretStore";
import { createExpoBiometric } from "../adapters/security/biometricLock";
import { createExpoShareAndPick } from "../adapters/sharing/deviceShare";
import { openExpoSqlExecutor } from "../adapters/sqlite/expoSqlDriver";
import { openSqliteLedgerStore } from "../adapters/sqlite/sqliteLedgerStore";
import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import { createChatWorkspaceStore } from "../state/chatWorkspaceStore";
import { gatewayOrNull } from "./aiAvailability";
import { createAppController, type AppController } from "./appController";
import { createDeviceFilePort, deviceDatabasePath, deviceFilesRoot, deviceLogsDir } from "./deviceFilePort";
import { createIdGenerator } from "./idGenerator";

export interface AppGraph {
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

async function openGateway(logger: AppLogger, requestId: string, rateGate: AiRateLimiter): Promise<AiGatewayPort | null> {
  try {
    const loaded = await loadAiConfig(createExpoSecretStore());
    if (!loaded.ok) {
      logger.warn("ai_request_failed", requestId, "mobile.ai", { drop: "invalid_body" });
      return null;
    }
    return gatewayOrNull(loaded.value, (config) =>
      createOpenAiGateway({ chat: config.chat, vision: config.vision, logger, rateGate }),
    );
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    logger.warn("ai_request_failed", requestId, "mobile.ai", { drop: "offline", reason_code: name });
    return null;
  }
}

export async function createAppGraph(): Promise<AppGraph> {
  const nextRequestId = createIdGenerator("req", () => Date.now());
  const nextErrorId = createIdGenerator("err", () => Date.now());
  const nextEntryId = createIdGenerator("ent", () => Date.now());
  const rateGate = createAiRateLimiter();
  const requestId = nextRequestId();
  const fs = createDeviceFilePort();
  const logger = new RollingFileLogger({
    fs,
    logsDir: deviceLogsDir(),
    now: () => new Date(),
  });
  try {
    const db = openExpoSqlExecutor("flowbook.db");
    const store = openSqliteLedgerStore(db);
    const dbPath = deviceDatabasePath("flowbook.db");
    const filesRoot = deviceFilesRoot();
    const secrets = createExpoSecretStore();
    const actor: ActorContext = {
      userId: "device-owner",
      role: "owner",
      authorizedWorkspaceIds: workspaceIds(db),
    };
    const gateway = await openGateway(logger, requestId, rateGate);
    const controller = createAppController({
      store,
      logger,
      gateway,
      fx: createFxRateService({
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
      entryId: nextEntryId,
      receiptPicker: createReceiptPicker(),
      pdfPort: createAndroidPdfAdapter(),
      device: {
        fs,
        db,
        dbPath,
        filesRoot,
        secrets,
        openGateway: (config) => createOpenAiGateway({ chat: config.chat, vision: config.vision, logger, rateGate }),
        biometric: createExpoBiometric(),
        share: createExpoShareAndPick(),
        openAt: (targetPath) => {
          const next = openExpoSqlExecutor(targetPath);
          try {
            const reopened = openSqliteLedgerStore(next);
            return { store: reopened, db: next, close: () => reopened.close() };
          } catch (error) {
            next.closeSync();
            throw error;
          }
        },
      },
    });
    const attachErrorCapture = (platform: string): (() => void) => installGlobalErrorCapture({
      logger,
      platform,
      appVersion: APP_VERSION,
      makeRequestId: nextErrorId,
    });
    return { controller, logger, attachErrorCapture };
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    logger.error("ui_render_failed", requestId, "mobile.ui", { reason_code: name });
    throw bootFailure(requestId, "BootFailure");
  }
}

export type { AppController };
