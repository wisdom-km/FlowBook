import { bindMainReset } from "./mainReset";
import type { BankRegion, WorkspaceType } from "@flowbook/core";
import type { AiSaveInput, ColdStartInput, DraftSeed, PickerInput, PreferenceInput } from "../ui/model/utilityModels";
import { addCompanyBook, completeColdStart, createAccountFromPicker, searchBanks, searchValuationAssets } from "./onboardingOps";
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
import { exportAccountantPack, shareAccountantPack } from "./accountantOps";
import {
  importClaimFromFile,
  pickBillFile,
  readBiometricStatus,
  restoreBackupFromFile,
  setBiometricEnabled,
  shareBackupFile,
  shareCalendarFile,
  shareLogFile,
  unlockBiometric,
} from "./deviceAccessOps";
import {
  exportBackup,
  exportLogs,
  importClaim,
  readDualModel,
  readPreferenceStatus,
  restoreBackup,
  saveDualModel,
  savePreferenceStatus,
  testModelConnection as probeModelConnection,
} from "./settingsOps";
import { readAppearance, saveAppearance, type AppearancePatch } from "./appearanceOps";
import { createChatSession, deleteChatSession, listChatSessions, selectChatSession, togglePinChatSession, type ChatSelection } from "./chatHistory";
import type { UtilityHost } from "./utilityHost";

export function bindUtility(host: UtilityHost, chats: ChatSelection) {
  const staged: StagedFiles = { importBytes: null };
  let backupBytes: Uint8Array | null = null;
  let claimBytes: Uint8Array | null = null;
  let biometricUnlocked = false;
  let lockRevision = 0;
  return {
    ...bindMainReset(host),
    workspaceCount(): number {
      return host.workspaces().length;
    },
    localFailure(message: string) {
      return { ok: false as const, requestId: host.deps.requestId(), message };
    },
    searchBanks(query: string, region: "all" | BankRegion) {
      return searchBanks(query, region);
    },
    searchValuationAssets(query: string) {
      return searchValuationAssets(query);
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
    confirmBatchCards(cardIds: readonly string[], overrides?: Parameters<typeof confirmBatchCards>[2]) {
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
    testModelConnection(role: "chat" | "vision", draft: AiSaveInput) {
      return probeModelConnection(host, role, draft);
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
    exportAccountantPack(period?: string) {
      return exportAccountantPack(host, period);
    },
    shareAccountantPack(period?: string) {
      return shareAccountantPack(host, period);
    },
    shareCalendarFile(months: 1 | 3) {
      return shareCalendarFile(host, months);
    },
    pickBillFile() {
      return pickBillFile(host);
    },
    readBiometricStatus() {
      return readBiometricStatus(host, biometricUnlocked);
    },
    setBiometricEnabled(enabled: boolean) {
      const revision = ++lockRevision;
      return setBiometricEnabled(host, enabled, (value) => {
        if (revision === lockRevision) biometricUnlocked = value;
      });
    },
    relockBiometric(): void {
      lockRevision++;
      biometricUnlocked = false;
    },
    async unlockBiometric() {
      const revision = ++lockRevision;
      const result = await unlockBiometric(host, (value) => {
        if (revision === lockRevision) biometricUnlocked = value;
      });
      if (revision !== lockRevision) return { ok:false as const, requestId:host.deps.requestId(), message:"账本已重新锁定，请重新验证。" };
      return result;
    },
    shareBackupFile() {
      return shareBackupFile(host);
    },
    restoreBackupFromFile() {
      return restoreBackupFromFile(host);
    },
    importClaimFromFile() {
      return importClaimFromFile(host);
    },
    shareLogFile() {
      return shareLogFile(host);
    },
    readAppearance() {
      return readAppearance(host);
    },
    saveAppearance(patch: AppearancePatch) {
      return saveAppearance(host, patch);
    },
    listChatSessions(query = "") {
      const workspace = host.current();
      const device = host.deps.device;
      if (workspace === null || device === undefined) {
        return Promise.resolve({ ok: true as const, selectedId: null, pinned: [], recent: [] });
      }
      return listChatSessions(device.fs, device.filesRoot, workspace.id, query, { logger: host.deps.logger, requestId: host.deps.requestId() }, chats);
    },
    createChatSession() {
      const workspace = host.current();
      const device = host.deps.device;
      const requestId = host.deps.requestId();
      if (workspace === null || device === undefined) {
        return Promise.resolve({ ok: false as const, requestId, message: "还没有账本。" });
      }
      return createChatSession(device.fs, device.filesRoot, workspace.id, host.deps.entryId(), host.deps.now(), {
        logger: host.deps.logger,
        requestId,
      }, chats).then((created) => {
        host.replaceThread(workspace.id, []);
        return created;
      });
    },
    selectChatSession(id: string) {
      const workspace = host.current();
      const device = host.deps.device;
      const requestId = host.deps.requestId();
      if (workspace === null || device === undefined) {
        return Promise.resolve({ ok: false as const, requestId, message: "还没有账本。" });
      }
      return selectChatSession(device.fs, device.filesRoot, workspace.id, id, { logger: host.deps.logger, requestId }, chats).then((found) => {
        if ("turns" in found) {
          host.replaceThread(workspace.id, found.turns);
        }
        return found;
      });
    },
    togglePinChatSession(id: string) {
      const workspace = host.current();
      const device = host.deps.device;
      const requestId = host.deps.requestId();
      if (workspace === null || device === undefined) {
        return Promise.resolve({ ok: false as const, requestId, message: "还没有账本。" });
      }
      return togglePinChatSession(device.fs, device.filesRoot, workspace.id, id, host.deps.now(), {
        logger: host.deps.logger,
        requestId,
      });
    },
    deleteChatSession(id: string) {
      const workspace = host.current();
      const device = host.deps.device;
      const requestId = host.deps.requestId();
      if (workspace === null || device === undefined) {
        return Promise.resolve({ ok: false as const, requestId, message: "还没有账本。" });
      }
      const selected = chats.get(workspace.id) === id;
      return deleteChatSession(device.fs, device.filesRoot, workspace.id, id, { logger: host.deps.logger, requestId }, chats).then((result) => {
        if (result.ok === true && selected) {
          host.replaceThread(workspace.id, []);
        }
        return result;
      });
    },
  };
}
