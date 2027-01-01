import {
  REASON,
  SUPPORTED_CURRENCIES,
  extractPdfReceipts,
  extractReceiptImages,
  type ReceiptDraft,
  type Workspace,
  type WorkspaceType,
} from "@flowbook/core";
import type { PickedPhoto } from "../adapters/media/receiptPicker";
import type { StoredTurn } from "./chatThread";
import { recordChatTurn, type ChatSelection } from "./chatHistory";
import type { AppControllerDeps } from "./appControllerTypes";
import { draftAccounts } from "./assistantDraftAccounts";
import type { InvoiceConfirmInput } from "./invoicePost";

const NO_VISION = "还没有配置识图模型，请先到「设置 → 识图模型」填写后再试。";

export interface ScanFailure {
  readonly ok: false;
  readonly reasonCode?: string;
  readonly requestId: string;
  readonly message: string;
}

export interface ScanCanceled {
  readonly ok: true;
  readonly canceled: true;
  readonly cardIds: readonly [];
  readonly openCardId: null;
}

export interface ScanReady {
  readonly ok: true;
  readonly cardIds: readonly string[];
  readonly openCardId: string | null;
  readonly message: string;
  readonly workspaceId: string;
  readonly isCurrent: () => boolean;
}

export type PhotoScanResult = ScanFailure | ScanCanceled | ScanReady;

export interface PdfNeedsSelection {
  readonly ok: true;
  readonly needsSelection: true;
  readonly token: string;
  readonly uri: string;
  readonly name: string;
  readonly totalPages: number;
  readonly suggestedPages: readonly number[];
}

export interface PdfReady extends ScanReady {
  readonly needsSelection: false;
}

export interface PdfCanceled extends ScanCanceled {
  readonly needsSelection: false;
}

export type PdfScanResult = ScanFailure | PdfNeedsSelection | PdfReady | PdfCanceled;

export interface ReceiptScanHost {
  readonly deps: AppControllerDeps;
  readonly threads: Map<string, StoredTurn[]>;
  readonly suggestions: Map<string, InvoiceConfirmInput>;
  current(): Workspace | null;
  readonly chats: ChatSelection;
}

const CANCELED: ScanCanceled = { ok: true, canceled: true, cardIds: [], openCardId: null };
const BUSY_MESSAGE = "上一张还在识别，请等它结束再试。";
const CONTEXT_MESSAGE = "账本或对话已经换过，这次识别没有写入。";

function fail(requestId: string, message: string): ScanFailure {
  return { ok: false, requestId, message };
}

function assistantText(count: number, shifted: boolean): string {
  if (shifted) {
    return `识别出 ${count} 张草稿。有的更像另一类账本，请点卡片核对，不会自动切换账本。`;
  }
  return `识别出 ${count} 张草稿。请点卡片或顶部「待确认」入账。`;
}

function crosses(draft: ReceiptDraft, current: WorkspaceType): boolean {
  return draft.schema === "personal" && draft.suggestedWorkspaceType !== null && draft.suggestedWorkspaceType !== current;
}

function toInput(draft: ReceiptDraft, imageUri: string | undefined, workspaceId: string): InvoiceConfirmInput {
  const currency = SUPPORTED_CURRENCIES.find((code) => code === draft.currency);
  const kept = { currency, workspaceId, ...(imageUri === undefined ? {} : { imageUri }) };
  if (draft.schema === "personal") {
    return {
      description: draft.merchant,
      txDate: draft.txDate,
      paymentAccountId: "",
      categoryAccountId: "",
      amountMinor: draft.amountMinor,
      netMinor: draft.amountMinor,
      taxMinor: 0,
      grossMinor: draft.amountMinor,
      linkPersonalAdvance: false,
      ...kept,
    };
  }
  return {
    description: draft.sellerName,
    txDate: draft.invoiceDate,
    paymentAccountId: "",
    categoryAccountId: "",
    amountMinor: draft.grossMinor,
    netMinor: draft.netMinor,
    taxMinor: draft.taxMinor,
    grossMinor: draft.grossMinor,
    taxRateBps: draft.taxRateBps,
    linkPersonalAdvance: false,
    ...kept,
  };
}

async function publish(
  host: ReceiptScanHost,
  workspace: Workspace,
  drafts: readonly ReceiptDraft[],
  imageUris: readonly (string | undefined)[],
  sessionId: string | null,
  valid: () => boolean,
  requestId: string,
  pdf?: { uri: string; pages: readonly number[]; total: number },
): Promise<ScanReady | ScanFailure> {
  if (drafts.some(draft => draft.docType === "bank_slip" && !draft.direction)) {
    host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "direction_unknown" });
    return fail(requestId, "银行截图资金方向不明确，请核对后手动记账。");
  }
  if (drafts.some((draft) => !SUPPORTED_CURRENCIES.some((code) => code === draft.currency))) {
    host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "currency_unknown" });
    return fail(requestId, "原币缺失或暂不支持，请核对票据币种后手动入账。");
  }
  await recordChatTurn(host.deps, host.chats, workspace.id, "assistant",
    "曾识别票据。草稿仅在本次运行中有效，请以待确认列表和流水为准。", { sessionId: sessionId ?? undefined, valid });
  if (!valid()) {
    host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "context_changed" });
    return { ...fail(requestId, CONTEXT_MESSAGE), reasonCode: "context_changed" };
  }
  const cards: StoredTurn["cards"][number][] = [];
  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index];
    if (draft === undefined) {
      continue;
    }
    const cardId = host.deps.entryId();
    const imageUri = imageUris[index];
    const page = pdf?.pages[index];
    const pdfSource = pdf && page ? { uri: pdf.uri, page, total: pdf.total } : undefined;
    const input = toInput(draft, imageUri, workspace.id);
    const direction = draft.direction ?? "expense";
    const accounts = input.currency && draft.direction
      ? draftAccounts(host.deps, workspace, direction, input.currency, draft.accountHint)
      : {};
    host.suggestions.set(cardId, { ...input, ...accounts, direction, accountRequired: draft.direction === "income" || !!draft.accountHint, pdfSource });
    const personal = draft.schema === "personal";
    cards.push({
      id: cardId,
      currency: input.currency, direction: draft.direction,
      title: personal ? draft.merchant : draft.sellerName,
      amountMinor: personal ? draft.amountMinor : draft.grossMinor,
      workspaceType: personal ? draft.suggestedWorkspaceType : "company",
    });
  }
  const shifted = drafts.some((draft) => crosses(draft, workspace.type));
  const text = assistantText(cards.length, shifted);
  const prior = host.deps.chat.getState().book(workspace.id).pendingCards;
  host.deps.chat.getState().setPendingCards(workspace.id, [
    ...prior,
    ...cards.map((card) => ({
      id: card.id,
      title: card.title,
      amountMinor: card.amountMinor,
      workspaceType: card.workspaceType,
    })),
  ]);
  const thread = [...(host.threads.get(workspace.id) ?? [])];
  thread.push({
    id: host.deps.entryId(),
    role: "assistant",
    text,
    alert: shifted ? "有的更像另一类账本，请点卡片核对，不会自动切换账本。" : null,
    cards,
    degraded: false,
    thinking: null,
    thoughtSeconds: 0,
  });
  host.threads.set(workspace.id, thread);
  const cardIds = cards.map((card) => card.id);
  return {
    ok: true,
    cardIds,
    isCurrent: valid,
    openCardId: cardIds.length === 1 ? cardIds[0] ?? null : null,
    message: text,
    workspaceId: workspace.id,
  };
}

export function bindReceiptScan(host: ReceiptScanHost) {
  let busy = false;
  let generation = 0;
  let pending: { uri: string; total: number; valid: () => boolean; token: string } | null = null;
  let valid = () => false;
  function cancelReceiptScan() { generation++; pending = null; }

  function rejectBusy(requestId: string): ScanFailure {
    host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "scan_busy" });
    return fail(requestId, BUSY_MESSAGE);
  }

  function contextLost(requestId: string): ScanFailure {
    host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "context_changed" });
    return { ...fail(requestId, CONTEXT_MESSAGE), reasonCode: "context_changed" };
  }

  async function enter<T>(run: (requestId: string) => Promise<T>): Promise<T | ScanFailure> {
    const requestId = host.deps.requestId();
    if (busy) {
      return rejectBusy(requestId);
    }
    busy = true;
    const initial = host.current()?.id;
    const version = generation;
    const revision = host.chats.revision();
    valid = () => version === generation && revision === host.chats.revision() && initial === host.current()?.id;
    try {
      return await run(requestId);
    } catch (error) {
      const denied = error instanceof Error && error.name === "AlbumDenied";
      host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: denied ? "album_denied" : "media_failed" });
      return fail(requestId, denied ? "没有相册权限，请检查系统设置。" : "附件读取失败，请检查文件后重新选择。");
    } finally {
      busy = false;
    }
  }

  async function scanReceiptPhotosUnlocked(photos: readonly PickedPhoto[], requestId: string): Promise<PhotoScanResult> {
    if (!valid()) return contextLost(requestId);
    const workspace = host.current();
    if (workspace === null) {
      return fail(requestId, "还没有账本。");
    }
    if (host.deps.gateway === null) {
      return { ...fail(requestId, NO_VISION), reasonCode: "no_vision" };
    }
    if (photos.length === 0) {
      return CANCELED;
    }
    const sessionId = host.chats.get(workspace.id);
    const extracted = await extractReceiptImages({
      requestId,
      workspaceType: workspace.type,
      images: photos.map((photo) => ({ mimeType: photo.mimeType, base64: photo.base64 })),
      gateway: host.deps.gateway,
      logger: host.deps.logger,
    });
    if (!valid()) return contextLost(requestId);
    if (!extracted.ok) {
      host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: extracted.error.reasonCode });
      const reason = extracted.error.reasonCode;
      return fail(requestId, reason === REASON.moneyNotInteger || reason === REASON.visionRejected
        ? "未能确认票据金额、币种或日期，请核对原件后重试。" : extracted.error.message);
    }
    return publish(host, workspace, extracted.value.drafts, photos.map((photo) => photo.uri), sessionId, valid, requestId);
  }

  async function scanSelectedPdfPagesUnlocked(uri: string, name: string, requestId: string, pages?: readonly number[]): Promise<PdfScanResult> {
    if (!valid()) return contextLost(requestId);
    const workspace = host.current();
    if (workspace === null) {
      return fail(requestId, "还没有账本。");
    }
    if (host.deps.gateway === null) {
      return { ...fail(requestId, NO_VISION), reasonCode: "no_vision" };
    }
    const pdf = host.deps.pdfPort;
    if (pdf === undefined) {
      return fail(requestId, "这台设备还不能读取 PDF。");
    }
    const sessionId = host.chats.get(workspace.id);
    const prior = pending;
    if (!pages) pending = null;
    if (pages && (!prior || prior.uri !== uri || !prior.valid())) return contextLost(requestId);
    const extracted = await extractPdfReceipts({
      isCurrent: valid,
      requestId,
      workspaceType: workspace.type,
      relPath: uri,
      ...(pages === undefined ? {} : { requestedPages: pages }),
      pdf: {
        getPageCount: async (path) => pages && prior ? { ok: true, value: prior.total } : pdf.getPageCount(path),
        renderPageToJpeg: (path, page) => pdf.renderPageToJpeg(path, page),
      },
      gateway: host.deps.gateway,
      logger: host.deps.logger,
    });
    if (!valid()) return contextLost(requestId);
    if (!extracted.ok) {
      host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: extracted.error.reasonCode });
      const reason = extracted.error.reasonCode;
      return fail(requestId, reason === REASON.moneyNotInteger || reason === REASON.visionRejected
        ? "未能确认票据金额、币种或日期，请核对原件后重试。" : extracted.error.message);
    }
    if (extracted.value.needsUserSelection) {
      if (!valid()) return contextLost(requestId);
      pending = { uri, total: extracted.value.totalPages, valid, token: requestId };
      return {
        ok: true,
        needsSelection: true,
        token: requestId,
        uri,
        name,
        totalPages: extracted.value.totalPages,
        suggestedPages: extracted.value.suggestedPages,
      };
    }
    if (!valid()) {
      return contextLost(requestId);
    }
    const ready = await publish(host, workspace, extracted.value.drafts, [], sessionId, valid, requestId, { uri, pages: extracted.value.selectedPages, total: extracted.value.totalPages });
    if (!ready.ok) return ready;
    pending = null;
    return { ...ready, needsSelection: false };
  }

  async function scanReceiptPhotos(photos: readonly PickedPhoto[]): Promise<PhotoScanResult> {
    return enter((requestId) => scanReceiptPhotosUnlocked(photos, requestId));
  }

  async function pickAndScanPhotos(): Promise<PhotoScanResult> {
    return enter(async (requestId) => {
      const picker = host.deps.receiptPicker;
      if (picker === undefined) {
        return fail(requestId, "这台设备还不能选择照片。");
      }
      const photos = await picker.pickPhotos();
      if (photos.length === 0) {
        return CANCELED;
      }
      return scanReceiptPhotosUnlocked(photos, requestId);
    });
  }

  async function takeAndScanPhoto(): Promise<PhotoScanResult> {
    return enter(async (requestId) => {
      const picker = host.deps.receiptPicker;
      if (picker === undefined) {
        return fail(requestId, "这台设备还不能拍照。");
      }
      try {
        const photo = await picker.takePhoto();
        if (photo === null) {
          return CANCELED;
        }
        return scanReceiptPhotosUnlocked([photo], requestId);
      } catch (error) {
        if (error instanceof Error && error.name === "CameraPermissionDenied") {
          host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "camera_denied" });
          return fail(requestId, "没有相机权限。请到系统设置里允许流记使用相机后再试。");
        }
        host.deps.logger.warn("scan_rejected", requestId, "mobile.receipt", { reason_code: "photo_failed" });
        return fail(requestId, "这次拍照没有完成。");
      }
    });
  }

  async function scanSelectedPdfPages(uri: string, name: string, pages?: readonly number[], token?: string): Promise<PdfScanResult> {
    if (token && token !== pending?.token) return contextLost(host.deps.requestId());
    return enter((requestId) => scanSelectedPdfPagesUnlocked(uri, name, requestId, pages));
  }

  async function pickAndInspectPdf(): Promise<PdfScanResult> {
    return enter(async (requestId) => {
      const picker = host.deps.receiptPicker;
      if (picker === undefined) {
        return fail(requestId, "这台设备还不能选择 PDF。");
      }
      const picked = await picker.pickPdf();
      if (picked === null) {
        return { ...CANCELED, needsSelection: false };
      }
      return scanSelectedPdfPagesUnlocked(picked.uri, picked.name, requestId);
    });
  }

  function noteAttachFault(): void {
    host.deps.logger.warn("scan_rejected", host.deps.requestId(), "mobile.receipt", { reason_code: "attach_threw" });
  }

  return { cancelReceiptScan, scanReceiptPhotos, pickAndScanPhotos, takeAndScanPhoto, pickAndInspectPdf, scanSelectedPdfPages, noteAttachFault };
}
