import type { WorkspaceType } from "../../domain/ledgerTypes";
import { parseIsoDate } from "../../domain/recurring";
import { planPdfPageSelection } from "../../domain/pdfSelection";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";
import { verifyInvoiceTotals } from "../../domain/tax";
import type { AppLogger } from "../../logging/logger";
import type { AiGatewayPort, VisionImageInput } from "../ports/aiGatewayPort";
import type { PdfPagePort } from "../ports/pdfPagePort";

const MODULE = "core.assistant";
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export interface ReceiptImage {
  readonly mimeType: string;
  readonly base64: string;
}

export interface PersonalReceiptDraft {
  readonly docType?: string;
  readonly direction?: "income" | "expense";
  readonly accountHint?: string;
  readonly schema: "personal";
  readonly txDate: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly merchant: string;
  readonly categoryHint: string;
  readonly suggestedWorkspaceType: "personal" | "company" | null;
}

export interface CompanyReceiptDraft {
  readonly direction?: "income" | "expense";
  readonly accountHint?: string;
  readonly schema: "company";
  readonly currency?: string;
  readonly docType: string;
  readonly invoiceNo: string;
  readonly invoiceDate: string;
  readonly sellerName: string;
  readonly buyerName: string;
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly grossMinor: number;
  readonly taxRateBps: number;
  readonly totalsMismatch: boolean;
  readonly warning: string | null;
}

export type ReceiptDraft = PersonalReceiptDraft | CompanyReceiptDraft;

export interface ImageExtractInput {
  readonly requestId: string;
  readonly workspaceType: WorkspaceType;
  readonly images: readonly ReceiptImage[];
  readonly gateway: AiGatewayPort;
  readonly logger: AppLogger;
}

export interface ImageExtractValue {
  readonly drafts: readonly ReceiptDraft[];
}

export interface PdfExtractInput {
  readonly isCurrent?: () => boolean;
  readonly requestId: string;
  readonly workspaceType: WorkspaceType;
  readonly relPath: string;
  readonly requestedPages?: readonly number[];
  readonly pdf: PdfPagePort;
  readonly gateway: AiGatewayPort;
  readonly logger: AppLogger;
}

export interface PdfExtractValue {
  readonly relPath: string;
  readonly totalPages: number;
  readonly needsUserSelection: boolean;
  readonly suggestedPages: readonly number[];
  readonly selectedPages: readonly number[];
  readonly drafts: readonly ReceiptDraft[];
}

function missingRequest(requestId: string): Result<never, DomainError> | null {
  if (requestId.trim().length === 0) {
    return err(domainError(REASON.missingRequestId, "缺少 request_id，本次没有识图，也没有写日志。"));
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  return value.trim();
}

function readMinor(record: Record<string, unknown>, key: string): Result<number, DomainError> {
  const value = record[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    return err(domainError(REASON.moneyNotInteger, `${key} 必须是整数。见 ARCHITECTURE.md 第 9.1 节。`));
  }
  return ok(value);
}

function workspaceHint(value: unknown): "personal" | "company" | null {
  return value === "personal" || value === "company" ? value : null;
}

function parsePersonal(record: Record<string, unknown>): Result<PersonalReceiptDraft, DomainError> {
  const txDate = readString(record, "txDate");
  const currency = readString(record, "currency");
  const merchant = readString(record, "merchant") ?? readString(record, "title");
  const categoryHint = readString(record, "categoryHint");
  const amountMinor = readMinor(record, "amountMinor");
  if (!amountMinor.ok) {
    return amountMinor;
  }
  if (amountMinor.value <= 0) {
    return err(domainError(REASON.nonPositiveAmount, "金额必须大于 0。见 PRD.md 第 7 节。"));
  }
  if (!txDate || !parseIsoDate(txDate).ok) {
    return err(domainError(REASON.visionRejected, "无法核实个人票据的交易日期。请核对票据后手动记账。"));
  }
  if (!currency || !merchant || !categoryHint) {
    return err(domainError(REASON.visionRejected, "个人票据缺少金额、币种、商户或分类，没有写入账本。"));
  }
  return ok({
    schema: "personal",
    ...(typeof record.docType === "string" ? { docType: record.docType } : {}),
    ...paymentDetails(record),
    txDate,
    amountMinor: amountMinor.value,
    currency,
    merchant,
    categoryHint,
    suggestedWorkspaceType: workspaceHint(record.suggestedWorkspaceType),
  });
}

const VAT_DOC_TYPES = new Set(["vat_special", "vat_normal"]);

function readText(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

function paymentDetails(record: Record<string, unknown>): Pick<PersonalReceiptDraft, "direction" | "accountHint"> {
  const direction = record.direction;
  const accountHint = readString(record, "accountHint");
  return {
    ...(direction === "income" || direction === "expense" ? { direction } : {}),
    ...(accountHint ? { accountHint } : {}),
  };
}

function parseCompany(record: Record<string, unknown>): Result<CompanyReceiptDraft, DomainError> {
  const docType = readString(record, "docType");
  const invoiceNo = readText(record, "invoiceNo");
  const invoiceDate = readString(record, "invoiceDate");
  const sellerName = readString(record, "sellerName");
  const buyerName = readText(record, "buyerName");
  const netMinor = readMinor(record, "netMinor");
  const taxMinor = readMinor(record, "taxMinor");
  const grossMinor = readMinor(record, "grossMinor");
  const taxRate = readMinor(record, "taxRateBps");
  if (!netMinor.ok) return err(netMinor.error);
  if (!taxMinor.ok) return err(taxMinor.error);
  if (!grossMinor.ok) return err(grossMinor.error);
  if (!taxRate.ok) return err(taxRate.error);
  if (grossMinor.value <= 0 || netMinor.value < 0 || taxMinor.value < 0) {
    return err(domainError(REASON.nonPositiveAmount, "价税金额不能为负，价税合计必须大于 0。见 PRD.md 第 7 节。"));
  }
  const vatDoc = docType !== null && VAT_DOC_TYPES.has(docType);
  if (!docType || !invoiceDate || !sellerName || (vatDoc && (invoiceNo.length === 0 || buyerName.length === 0))) {
    return err(domainError(REASON.visionRejected, "公司税票字段不完整，没有写入账本。"));
  }
  const checked = verifyInvoiceTotals(netMinor.value, taxMinor.value, grossMinor.value, taxRate.value);
  const warning = checked.ok ? null : checked.error.reasonCode === REASON.invoiceTotalsMismatch ? checked.error.message : null;
  if (!checked.ok && warning === null) {
    return err(checked.error);
  }
  return ok({
    schema: "company",
    ...paymentDetails(record),
    currency: readText(record, "currency"),
    docType,
    invoiceNo,
    invoiceDate,
    sellerName,
    buyerName,
    netMinor: netMinor.value,
    taxMinor: taxMinor.value,
    grossMinor: grossMinor.value,
    taxRateBps: taxRate.value,
    totalsMismatch: warning !== null,
    warning,
  });
}

function stripFence(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith("```")) {
    return trimmed;
  }
  const newline = trimmed.indexOf("\n");
  if (newline < 0) {
    return trimmed;
  }
  let body = trimmed.slice(newline + 1);
  if (body.endsWith("```")) {
    body = body.slice(0, -3);
  }
  return body.trim();
}

function parseDraft(rawText: string, schema: WorkspaceType): Result<ReceiptDraft, DomainError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFence(rawText)) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return err(domainError(REASON.visionRejected, "识图结果不是可确认的草稿，没有写入账本。"));
    }
    throw error;
  }
  if (!isRecord(parsed)) {
    return err(domainError(REASON.visionRejected, "识图结果不是可确认的草稿，没有写入账本。"));
  }
  return schema === "personal" ? parsePersonal(parsed) : parseCompany(parsed);
}

async function readDrafts(
  requestId: string,
  schema: WorkspaceType,
  images: readonly VisionImageInput[],
  gateway: AiGatewayPort,
): Promise<Result<readonly ReceiptDraft[], DomainError>> {
  const results = await Promise.all(
    images.map((image) => gateway.extractVision({ requestId, image, schema })),
  );
  const drafts: ReceiptDraft[] = [];
  for (const result of results) {
    if (!result.ok) {
      return err(result.error);
    }
    const draft = parseDraft(result.value.rawText, schema);
    if (!draft.ok) {
      return err(draft.error);
    }
    drafts.push(draft.value);
  }
  return ok(drafts);
}

function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    const chunk = (first << 16) | ((second ?? 0) << 8) | (third ?? 0);
    out += B64[(chunk >> 18) & 63];
    out += B64[(chunk >> 12) & 63];
    out += second === undefined ? "=" : B64[(chunk >> 6) & 63];
    out += third === undefined ? "=" : B64[chunk & 63];
  }
  return out;
}

export async function extractReceiptImages(input: ImageExtractInput): Promise<Result<ImageExtractValue, DomainError>> {
  const rejected = missingRequest(input.requestId);
  if (rejected) {
    return rejected;
  }
  if (input.images.length < 1 || input.images.length > 5) {
    return err(domainError(REASON.visionRejected, "一次只能识别 1 到 5 张图片，没有发送网络请求。"));
  }
  const drafts = await readDrafts(input.requestId, input.workspaceType, input.images, input.gateway);
  if (!drafts.ok) {
    return err(drafts.error);
  }
  return ok({ drafts: drafts.value });
}

export async function extractPdfReceipts(input: PdfExtractInput): Promise<Result<PdfExtractValue, DomainError>> {
  const rejected = missingRequest(input.requestId);
  if (rejected) {
    return rejected;
  }
  let totalPages: number;
  try {
    const count = await input.pdf.getPageCount(input.relPath);
    if (!count.ok) {
      input.logger.error("pdf_render_failed", input.requestId, MODULE, {
        total_pages: 0,
        selected_count: 0,
        cause: count.error.reasonCode,
      });
      return err(count.error);
    }
    totalPages = count.value;
  } catch {
    input.logger.error("pdf_render_failed", input.requestId, MODULE, {
      total_pages: 0,
      selected_count: 0,
      cause: "render_threw",
    });
    return err(domainError(REASON.gatewayFailed, "PDF 页数读取失败，没有识图，也没有改原文件。"));
  }
  const plan = planPdfPageSelection(totalPages, input.requestedPages, input.relPath);
  if (!plan.ok) {
    return err(plan.error);
  }
  if (plan.value.needsUserSelection) {
    return ok({
      relPath: input.relPath,
      totalPages,
      needsUserSelection: true,
      suggestedPages: plan.value.suggestedPages,
      selectedPages: plan.value.selectedPages,
      drafts: [],
    });
  }
  const selected = plan.value.selectedPages;
  let jpegPages: Uint8Array[];
  try {
    const rendered = await Promise.all(selected.map((pageNumber) => input.pdf.renderPageToJpeg(input.relPath, pageNumber)));
    const pages: Uint8Array[] = [];
    for (const jpeg of rendered) {
      if (!jpeg.ok) {
        input.logger.error("pdf_render_failed", input.requestId, MODULE, {
          total_pages: totalPages,
          selected_count: selected.length,
          cause: jpeg.error.reasonCode,
        });
        return err(jpeg.error);
      }
      pages.push(jpeg.value);
    }
    jpegPages = pages;
  } catch {
    input.logger.error("pdf_render_failed", input.requestId, MODULE, {
      total_pages: totalPages,
      selected_count: selected.length,
      cause: "render_threw",
    });
    return err(domainError(REASON.gatewayFailed, "PDF 选页渲染失败，没有识图，也没有改原文件。"));
  }
  input.logger.info("pdf_render_done", input.requestId, MODULE, {
    total_pages: totalPages,
    selected_count: selected.length,
  });
  if (input.isCurrent && !input.isCurrent()) return err(domainError(REASON.visionRejected, "识别已取消。"));
  const images = jpegPages.map((bytes) => ({ mimeType: "image/jpeg", base64: bytesToBase64(bytes) }));
  const drafts = await readDrafts(input.requestId, input.workspaceType, images, input.gateway);
  if (!drafts.ok) {
    return err(drafts.error);
  }
  return ok({
    relPath: input.relPath,
    totalPages,
    needsUserSelection: false,
    suggestedPages: plan.value.suggestedPages,
    selectedPages: selected,
    drafts: drafts.value,
  });
}
