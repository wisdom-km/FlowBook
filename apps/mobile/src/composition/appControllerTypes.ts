import type { ReminderAlarmPort } from "./reminders";
import type { ActorContext, AiDualModelConfig, AiGatewayPort, AppLogger, FxRatePort, PdfPagePort, SecretStorePort } from "@flowbook/core";
import type { ReceiptPickerPort } from "../adapters/media/receiptPicker";
import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import type { BiometricPort } from "../adapters/security/biometricLock";
import type { ShareAndPickPort } from "../adapters/sharing/deviceShare";
import type { FileSystemPort } from "../adapters/storage/fileSystemPort";
import type { AppLedger, ChatPort } from "./appLedger";

export interface OpenedDatabase {
  readonly store: AppLedger;
  readonly db: SqlExecutor;
  close(): void;
}

export interface DevicePorts {
  readonly testOnly?: boolean;
  readonly fs: FileSystemPort;
  readonly db: SqlExecutor;
  readonly dbPath: string;
  readonly filesRoot: string;
  readonly secrets: SecretStorePort;
  readonly openGateway: (config: AiDualModelConfig) => AiGatewayPort;
  readonly openAt: (dbPath: string) => OpenedDatabase;
  readonly biometric?: BiometricPort;
  readonly share?: ShareAndPickPort;
}

export interface AppControllerDeps {
  readonly assistantToolPilot?: boolean;
  readonly assistantTiming?: boolean;
  readonly store: AppLedger;
  readonly logger: AppLogger;
  readonly gateway: AiGatewayPort | null;
  readonly fx: FxRatePort | null;
  readonly chat: ChatPort;
  readonly actor: ActorContext;
  readonly now: () => string;
  readonly requestId: () => string;
  readonly entryId: () => string;
  readonly device?: DevicePorts;
  readonly receiptPicker?: ReceiptPickerPort;
  readonly reminderAlarms?: ReminderAlarmPort;
  readonly pdfPort?: PdfPagePort;
}
