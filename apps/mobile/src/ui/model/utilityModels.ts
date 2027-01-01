import type { BankRegion, CurrencyCode, GroupKind, WorkspaceType } from "@flowbook/core";
import type { FontPreference } from "../tokens/tokens";

export interface ColdStartInput {
  readonly personalName: string;
  readonly baseCurrency: CurrencyCode;
  readonly companyName: string | null;
  readonly presetCodes: readonly string[];
}

export interface CreatedAccount {
  readonly id: string;
  readonly name: string;
  readonly workspaceId: string;
  readonly includeInNetWorth: boolean;
}

export interface ColdStartValue {
  readonly ok: true;
  readonly personalId: string;
  readonly companyId: string | null;
  readonly accounts: readonly CreatedAccount[];
}

export interface PickerInput {
  readonly name: string;
  readonly last4: string;
  readonly currency: CurrencyCode;
  readonly groupKind: GroupKind;
  readonly openingBalanceText: string;
  readonly billingDayText?: string;
  readonly dueDayText?: string;
  readonly creditLimitText?: string;
  readonly includeInNetWorth: boolean;
  readonly presetCode: string | null;
}

export interface PickerValue {
  readonly ok: true;
  readonly accountId: string;
  readonly name: string;
}

export interface BankChoice {
  readonly code: string;
  readonly name: string;
  readonly region: BankRegion;
  readonly currency: CurrencyCode;
  readonly groupKind: GroupKind;
}

export interface PdfPlanView {
  readonly ok: true;
  readonly totalPages: number;
  readonly selectedPages: readonly number[];
  readonly needsUserSelection: boolean;
  readonly suggestedPages: readonly number[];
  readonly relPath: string | null;
  readonly message: string;
}

export interface DraftSeed {
  readonly id: string;
  readonly title: string;
  readonly amountMinor: number;
  readonly workspaceType: WorkspaceType | null;
  readonly paymentAccountId: string;
  readonly categoryAccountId: string;
}

export interface PendingDraftView {
  readonly id: string;
  readonly title: string;
  readonly amountMinor: number;
  readonly workspaceType: WorkspaceType | null;
  readonly crossBook: boolean;
  readonly paymentAccountId: string;
}

export interface CalendarExportView {
  readonly ok: true;
  readonly channel: "ics" | "gemini_prompt";
  readonly text: string;
  readonly itemCount: number;
  readonly requestId: string;
}

export interface BillRowView {
  readonly title: string;
  readonly badge: string;
  readonly kind: "standard" | "transfer";
}

export interface BillImportView {
  readonly ok: true;
  readonly added: number;
  readonly transfer: number;
  readonly skipped: number;
  readonly rows: readonly BillRowView[];
  readonly requestId: string;
  readonly snapshotPath: string | null;
}

export interface AiPublicView {
  readonly ok: true;
  readonly chatConfigured: boolean;
  readonly visionConfigured: boolean;
  readonly chatBaseUrl: string;
  readonly chatModel: string;
  readonly assistantToolReasoning?: "default" | "low";
  readonly assistantToolMode?: "off" | "native" | "json" | "json-stream";
  readonly visionBaseUrl: string;
  readonly visionModel: string;
}

export interface AiSaveInput {
  readonly chatBaseUrl: string;
  readonly chatModel: string;
  readonly chatApiKey: string;
  readonly assistantToolReasoning?: "default" | "low";
  readonly assistantToolMode?: "off" | "native" | "json" | "json-stream";
  readonly visionBaseUrl: string;
  readonly visionModel: string;
  readonly visionApiKey: string;
}

export interface AiSaveResult {
  readonly ok: true;
  readonly requestId: string;
  readonly message: string;
  readonly chatConfigured: boolean;
  readonly visionConfigured: boolean;
}

export interface PreferenceView {
  readonly ok: true;
  readonly fontPreference: FontPreference;
  readonly privacyHidden: boolean;
}

export interface PreferenceInput {
  readonly fontPreference: FontPreference;
  readonly privacyHidden: boolean;
}

export interface BytesView {
  readonly ok: true;
  readonly requestId: string;
  readonly bytes: Uint8Array;
}

export interface DoneView {
  readonly ok: true;
  readonly requestId: string;
  readonly message: string;
}

export interface LogView {
  readonly ok: true;
  readonly requestId: string;
  readonly text: string;
}

export interface PackView {
  readonly ok: true;
  readonly requestId: string;
  readonly message: string;
  readonly filename: string;
  readonly bytes: Uint8Array;
  readonly entries: number;
}

export interface BiometricStatus {
  readonly ok: true;
  readonly enabled: boolean;
  readonly available: boolean;
  readonly locked: boolean;
}

export interface BillPickView {
  readonly ok: true;
  readonly requestId: string;
  readonly csvText: string | null;
  readonly xlsxBytes: Uint8Array | null;
}
