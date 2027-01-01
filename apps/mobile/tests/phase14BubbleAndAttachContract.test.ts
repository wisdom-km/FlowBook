import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  err,
  ok,
  domainError,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type PdfPagePort,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import type { ReceiptPickerPort } from "../src/adapters/media/receiptPicker";
import { createAppController, type AppController } from "../src/composition/appController";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";
import { openSqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MERCHANT = "星巴克咖啡";
const AMOUNT = "3850";
const PHOTO_URI = "content://phase14/receipt-1";
const PHOTO_B64 = "B64PHASE14TOKEN";
const PDF_URI = "content://phase14/bill.pdf";
const NO_VISION = "还没有配置识图模型，请先到「设置 → 识图模型」填写后再试。";

function source(rel: string): string {
  return readFileSync(path.join(HERE, "..", rel), "utf8");
}

interface Env {
  readonly dir: string;
  readonly controller: AppController;
  readonly lines: string[];
  readonly calls: string[];
  close(): void;
}

const opened: Env[] = [];

function logger(lines: string[]): AppLogger {
  const write = (level: string) => (event: string, requestId: string, module: string, fields?: object): void => {
    lines.push(JSON.stringify({ level, event, requestId, module, fields }));
  };
  return { info: write("info"), warn: write("warn"), error: write("error") };
}

function openEnv(options: { readonly gateway: AiGatewayPort | null; readonly picker?: ReceiptPickerPort; readonly pdf?: PdfPagePort; readonly calls: string[] }): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-p14-"));
  const lines: string[] = [];
  let seq = 0;
  const db = openNodeSqlExecutor(path.join(dir, "ledger.db"));
  const store = openSqliteLedgerStore(db);
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const controller = createAppController({
    store,
    logger: logger(lines),
    gateway: options.gateway,
    fx: null,
    chat: createChatWorkspaceStore(),
    actor,
    now: () => "2026-12-26T08:00:00.000Z",
    requestId: () => `req_${++seq}`,
    entryId: () => `id_${++seq}`,
    ...(options.picker === undefined ? {} : { receiptPicker: options.picker }),
    ...(options.pdf === undefined ? {} : { pdfPort: options.pdf }),
    device: {
      fs: nodeFileSystem(),
      db,
      dbPath: path.join(dir, "ledger.db"),
      filesRoot: path.join(dir, "files"),
      secrets: { async getSecret() { return null; }, async setSecret() {}, async deleteSecret() {} },
      openGateway: () => options.gateway ?? { async streamChat() { return err(domainError("gateway_failed", "unused")); }, async extractVision() { return err(domainError("gateway_failed", "unused")); }, async testModelConnection() { return err(domainError("gateway_failed", "unused")); } },
      openAt: (target) => {
        const next = openNodeSqlExecutor(target);
        const reopened = openSqliteLedgerStore(next);
        return { store: reopened, db: next, close: () => reopened.close() };
      },
    },
  });
  const env: Env = { dir, controller, lines, calls: options.calls, close: () => store.close() };
  opened.push(env);
  return env;
}

function personalGateway(calls: string[]): AiGatewayPort {
  return {
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() {
      calls.push("vision");
      return ok({
        rawText: JSON.stringify({
          txDate: "2026-12-26",
          amountMinor: 3850,
          currency: "CNY",
          merchant: MERCHANT,
          categoryHint: "餐饮",
          suggestedWorkspaceType: "personal",
        }),
      });
    },
  };
}

function assertPrivate(env: Env, extra: string): void {
  const joined = `${env.lines.join("\n")}\n${extra}`;
  for (const token of [PHOTO_B64, PHOTO_URI, AMOUNT, MERCHANT, PDF_URI]) {
    expect(joined).not.toContain(token);
  }
}

afterEach(() => {
  for (const env of opened) {
    env.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 14 bubble overflow and wechat attach tray", () => {
  it("draws the callout in one column and shrinks list rows", () => {
    const bubble = source("src/ui/components/AiBubble.tsx");
    expect(bubble).not.toContain("calloutBar");
    const callout = bubble.slice(bubble.indexOf('block.kind === "callout"'), bubble.indexOf("return <View key={`d-"));
    expect(callout).not.toContain("inRow");
    expect(callout).toContain("borderLeftColor: theme.primary");
    expect(bubble).toContain("borderLeftWidth: 3");
    const flex = bubble.slice(bubble.indexOf("flexFill:"), bubble.indexOf("calloutText:"));
    expect(flex).toContain("flexShrink: 1");
    expect(flex).not.toContain("flex: 1");
    expect(bubble).toContain('width: "92%"');
    const tray = source("src/ui/components/ComposerAttachTray.tsx");
    for (const label of ["相册", "拍摄", "账单导入", "PDF 票据"]) {
      expect(tray).toContain(label);
    }
    const batch = source("src/ui/screens/AiBatchConfirmSheet.tsx");
    expect(batch).not.toContain("原 PDF 相对路径");
    expect(batch).not.toContain("生成选页建议");
    const confirm = source("src/ui/screens/AiConfirmInvoiceScreen.tsx");
    expect(confirm).toContain("<Image");
    expect(confirm).toContain("parseYuanToMinor");
    expect(confirm).toContain("parseDecimalToMinor");
    expect(confirm).toContain("minorScale");
    expect(confirm).not.toMatch(/\*\s*100/);
    const gateway = source("src/adapters/ai/openAiGateway.ts");
    const company = gateway.slice(gateway.lastIndexOf("docType"));
    expect(company).toContain("图片未标日期时用");
    const kotlin = readFileSync(path.join(HERE, "..", "android", "app", "src", "main", "java", "io", "github", "wisdomkm", "flowbook", "FlowPdfModule.kt"), "utf8");
    expect(kotlin).toContain("minOf(1f, MAX_EDGE");
    expect(kotlin).not.toContain(", error)");
  });

  it("refuses scanning when no vision model is configured", async () => {
    const calls: string[] = [];
    const env = openEnv({ gateway: null, calls });
    const started = env.controller.completeColdStart({ personalName: "个人日常", baseCurrency: "CNY", companyName: null, presetCodes: [] });
    expect(started.ok).toBe(true);
    const result = await env.controller.scanReceiptPhotos([{ uri: PHOTO_URI, mimeType: "image/jpeg", base64: PHOTO_B64 }]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toBe(NO_VISION);
    }
    assertPrivate(env, "");
  });

  it("keeps the photo uri in memory and out of logs and chat json", async () => {
    const calls: string[] = [];
    const env = openEnv({ gateway: personalGateway(calls), calls });
    const started = env.controller.completeColdStart({ personalName: "个人日常", baseCurrency: "CNY", companyName: null, presetCodes: [] });
    expect(started.ok).toBe(true);
    const result = await env.controller.scanReceiptPhotos([{ uri: PHOTO_URI, mimeType: "image/jpeg", base64: PHOTO_B64 }]);
    expect(result.ok).toBe(true);
    if (!result.ok || !("cardIds" in result)) {
      return;
    }
    expect(result.cardIds).toHaveLength(1);
    expect(result.openCardId).toBe(result.cardIds[0]);
    const cardId = result.cardIds[0] ?? "";
    expect(env.controller.suggestion(cardId)?.imageUri).toBe(PHOTO_URI);
    expect(env.controller.messages().some((message) => message.cards.some((card) => card.id === cardId))).toBe(true);
    const workspaceId = env.controller.currentWorkspace()?.id ?? "";
    const chatFile = path.join(env.dir, "files", "chats", `chat-sessions-${workspaceId}.json`);
    const chat = readFileSync(chatFile, "utf8");
    expect(chat).toContain("待确认");
    assertPrivate(env, chat);
    expect(calls).toEqual(["vision"]);
  });

  it("asks for a page choice when a pdf has more than five pages", async () => {
    const calls: string[] = [];
    const pdf: PdfPagePort = {
      async getPageCount() {
        calls.push("count");
        return ok(8);
      },
      async renderPageToJpeg() {
        calls.push("render");
        return err(domainError("gateway_failed", "should-not-render"));
      },
    };
    const gateway: AiGatewayPort = {
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() {
        calls.push("vision");
        return err(domainError("gateway_failed", "should-not-vision"));
      },
    };
    const picker: ReceiptPickerPort = {
      async pickPhotos() { return []; },
      async takePhoto() { return null; },
      async pickPdf() { return { uri: PDF_URI, name: "发票.pdf" }; },
    };
    const env = openEnv({ gateway, picker, pdf, calls });
    const started = env.controller.completeColdStart({ personalName: "个人日常", baseCurrency: "CNY", companyName: null, presetCodes: [] });
    expect(started.ok).toBe(true);
    const result = await env.controller.pickAndInspectPdf();
    expect(result.ok).toBe(true);
    if (result.ok && "needsSelection" in result && result.needsSelection) {
      expect(result.totalPages).toBe(8);
      expect(result.suggestedPages).toEqual([1, 8]);
      expect(result.name).toBe("发票.pdf");
    } else {
      throw new Error("expected page selection");
    }
    expect(calls).not.toContain("render");
    expect(calls).not.toContain("vision");
    expect(calls.filter((call) => call === "count").length).toBeGreaterThan(0);
    assertPrivate(env, "");
  });
});
