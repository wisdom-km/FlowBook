import type { BankRegion, WorkspaceType } from "@flowbook/core";
import type { AiSaveInput, ColdStartInput, DraftSeed, PickerInput, PreferenceInput } from "../ui/model/utilityModels";
import { addCompanyBook, completeColdStart, createAccountFromPicker, searchBanks } from "./onboardingOps";
import {
  commitImport,
  confirmBatchCards,
  exportCalendarRange,
  pendingDrafts,
  planPdfPages,
  previewImport,
  stageDraftCards,
  transferCardToWorkspace,
  type ImportRequest,
  type StagedFiles,
} from "./toolOps";
import {
  exportBackup,
  exportLogs,
  importClaim,
  readDualModel,
  readPreferenceStatus,
  restoreBackup,
  saveDualModel,
  savePreferenceStatus,
} from "./settingsOps";
import type { UtilityHost } from "./utilityHost";

export function bindUtility(host: UtilityHost) {
  const staged: StagedFiles = { importBytes: null };
  let backupBytes: Uint8Array | null = null;
  let claimBytes: Uint8Array | null = null;
  return {
    workspaceCount(): number {
      return host.workspaces().length;
    },
    localFailure(message: string) {
      return { ok: false as const, requestId: host.deps.requestId(), message };
    },
    searchBanks(query: string, region: "all" | BankRegion) {
      return searchBanks(query, region);
    },
    completeColdStart(input: ColdStartInput) {
      return completeColdStart(host, input);
    },
    addCompanyBook(name: string) {
      return addCompanyBook(host, name);
    },
    createAccountFromPicker(input: PickerInput) {
      return createAccountFromPicker(host, input);
    },
    planPdfPages(totalPages: number, requestedPages?: readonly number[], relPath?: string) {
      return planPdfPages(host, totalPages, requestedPages, relPath);
    },
    stageDraftCards(cards: readonly DraftSeed[]) {
      return stageDraftCards(host, cards);
    },
    pendingDrafts() {
      return pendingDrafts(host);
    },
    confirmBatchCards(cardIds: readonly string[], overrides?: { readonly paymentAccountId?: string; readonly categoryAccountId?: string }) {
      return confirmBatchCards(host, cardIds, overrides);
    },
    transferCardToWorkspace(cardId: string, targetWorkspaceType: WorkspaceType) {
      return transferCardToWorkspace(host, cardId, targetWorkspaceType);
    },
    exportCalendarRange(months: 1 | 3, channel: "ics" | "gemini_prompt") {
      return exportCalendarRange(host, months, channel);
    },
    stageImportBytes(bytes: Uint8Array | null): void {
      staged.importBytes = bytes;
    },
    previewImport(input: ImportRequest) {
      return previewImport(host, input, staged);
    },
    commitImport(input: ImportRequest) {
      return commitImport(host, input, staged);
    },
    readDualModel() {
      return readDualModel(host);
    },
    saveDualModel(input: AiSaveInput) {
      return saveDualModel(host, input);
    },
    readPreferenceStatus() {
      return readPreferenceStatus(host);
    },
    savePreferenceStatus(input: PreferenceInput) {
      return savePreferenceStatus(host, input);
    },
    exportBackup() {
      const packed = exportBackup(host);
      if (packed.ok) {
        backupBytes = packed.bytes;
      }
      return packed;
    },
    stagedBackupBytes(): Uint8Array | null {
      return backupBytes;
    },
    restoreBackup(bytes: Uint8Array) {
      return restoreBackup(host, bytes);
    },
    stageClaimBytes(bytes: Uint8Array | null): void {
      claimBytes = bytes;
    },
    importClaim(bytes: Uint8Array) {
      return importClaim(host, bytes);
    },
    importStagedClaim() {
      if (claimBytes === null) {
        return { ok: false as const, requestId: host.deps.requestId(), message: "还没有报销包字节。" };
      }
      return importClaim(host, claimBytes);
    },
    exportLogs() {
      return exportLogs(host);
    },
  };
}
