import {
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
import type { InvoiceConfirmInput } from "./invoicePost";

const NO_VISION = "还没有配置识图模型，请先到「设置 → 识图模型」填写后再试。";

export interface ScanFailure {
  readonly ok: false;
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
}

export type PhotoScanResult = ScanFailure | ScanCanceled | ScanReady;

export interface PdfNeedsSelection {
  readonly ok: true;
  readonly needsSelection: true;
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

function toInput(draft: ReceiptDraft, imageUri: string | undefined): InvoiceConfirmInput {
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
      ...(imageUri === undefined ? {} : { imageUri }),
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
    ...(imageUri === undefined ? {} : { imageUri }),
  };
}

async function publish(
  host: ReceiptScanHost,
  workspace: Workspace,
  drafts: readonly ReceiptDraft[],
  imageUris: readonly (string | undefined)[],
): Promise<ScanReady> {
  const cards: StoredTurn["cards"][number][] = [];
  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index];
    if (draft === undefined) {
      continue;
    }
    const cardId = host.deps.entryId();
    const imageUri = imageUris[index];
    host.suggestions.set(cardId, toInput(draft, imageUri));
    const personal = draft.schema === "personal";
    cards.push({
      id: cardId,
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
  await recordChatTurn(host.deps, host.chats, workspace.id, "assistant", text);
  const cardIds = cards.map((card) => card.id);
  return {
    ok: true,
    cardIds,
    openCardId: cardIds.length === 1 ? cardIds[0] ?? null : null,
    message: text,
  };
}

export function bindReceiptScan(host: ReceiptScanHost) {
  async function scanReceiptPhotos(photos: readonly PickedPhoto[]): Promise<PhotoScanResult> {
    const requestId = host.deps.requestId();
    const workspace = host.current();
    if (workspace === null) {
      return fail(requestId, "还没有账本。");
    }
    if (host.deps.gateway === null) {
      return fail(requestId, NO_VISION);
    }
    if (photos.length === 0) {
      return CANCELED;
    }
    const extracted = await extractReceiptImages({
      requestId,
      workspaceType: workspace.type,
      images: photos.map((photo) => ({ mimeType: photo.mimeType, base64: photo.base64 })),
      gateway: host.deps.gateway,
      logger: host.deps.logger,
    });
    if (!extracted.ok) {
      return fail(requestId, extracted.error.message);
    }
    return publish(host, workspace, extracted.value.drafts, photos.map((photo) => photo.uri));
  }

  async function pickAndScanPhotos(): Promise<PhotoScanResult> {
    const picker = host.deps.receiptPicker;
    if (picker === undefined) {
      return fail(host.deps.requestId(), "这台设备还不能选择照片。");
    }
    const photos = await picker.pickPhotos();
    if (photos.length === 0) {
      return CANCELED;
    }
    return scanReceiptPhotos(photos);
  }

  async function takeAndScanPhoto(): Promise<PhotoScanResult> {
    const picker = host.deps.receiptPicker;
    if (picker === undefined) {
      return fail(host.deps.requestId(), "这台设备还不能拍照。");
    }
    try {
      const photo = await picker.takePhoto();
      if (photo === null) {
        return CANCELED;
      }
      return scanReceiptPhotos([photo]);
    } catch (error) {
      const requestId = host.deps.requestId();
      if (error instanceof Error && error.name === "CameraPermissionDenied") {
        return fail(requestId, "没有相机权限。请到系统设置里允许流记使用相机后再试。");
      }
      return fail(requestId, "这次拍照没有完成。");
    }
  }

  async function scanSelectedPdfPages(uri: string, name: string, pages?: readonly number[]): Promise<PdfScanResult> {
    const requestId = host.deps.requestId();
    const workspace = host.current();
    if (workspace === null) {
      return fail(requestId, "还没有账本。");
    }
    if (host.deps.gateway === null) {
      return fail(requestId, NO_VISION);
    }
    const pdf = host.deps.pdfPort;
    if (pdf === undefined) {
      return fail(requestId, "这台设备还不能读取 PDF。");
    }
    const extracted = await extractPdfReceipts({
      requestId,
      workspaceType: workspace.type,
      relPath: uri,
      ...(pages === undefined ? {} : { requestedPages: pages }),
      pdf,
      gateway: host.deps.gateway,
      logger: host.deps.logger,
    });
    if (!extracted.ok) {
      return fail(requestId, extracted.error.message);
    }
    if (extracted.value.needsUserSelection) {
      const counted = await pdf.getPageCount(uri);
      if (!counted.ok) {
        return fail(requestId, counted.error.message);
      }
      return {
        ok: true,
        needsSelection: true,
        uri,
        name,
        totalPages: counted.value,
        suggestedPages: extracted.value.suggestedPages,
      };
    }
    const ready = await publish(host, workspace, extracted.value.drafts, []);
    return { ...ready, needsSelection: false };
  }

  async function pickAndInspectPdf(): Promise<PdfScanResult> {
    const picker = host.deps.receiptPicker;
    if (picker === undefined) {
      return fail(host.deps.requestId(), "这台设备还不能选择 PDF。");
    }
    const picked = await picker.pickPdf();
    if (picked === null) {
      return { ...CANCELED, needsSelection: false };
    }
    return scanSelectedPdfPages(picked.uri, picked.name);
  }

  return { scanReceiptPhotos, pickAndScanPhotos, takeAndScanPhoto, pickAndInspectPdf, scanSelectedPdfPages };
}
