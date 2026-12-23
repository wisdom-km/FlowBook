import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  REASON,
  domainError,
  err,
  extractPdfReceipts,
  extractReceiptImages,
  ok,
  type AiGatewayPort,
  type PdfPagePort,
  type VisionExtractRequest,
} from "../src/index";
import { actor, capture, must, personalBook } from "./ledgerFixture";

const REL = "receipts/keep-me.pdf";

function personalRaw(merchant: string): string {
  return JSON.stringify({
    txDate: "2026-12-01",
    amountMinor: 1280,
    currency: "CNY",
    merchant,
    categoryHint: "餐饮",
    suggestedWorkspaceType: "personal",
  });
}

function companyRaw(grossMinor: number): string {
  return JSON.stringify({
    docType: "vat_normal",
    invoiceNo: "INV-1",
    invoiceDate: "2026-12-02",
    sellerName: "甲",
    buyerName: "乙",
    netMinor: 100,
    taxMinor: 13,
    grossMinor,
    taxRateBps: 1300,
  });
}

function visionGateway(raws: readonly string[]): AiGatewayPort & { calls: VisionExtractRequest[]; maxInflight: () => number } {
  const calls: VisionExtractRequest[] = [];
  let inflight = 0;
  let maxInflight = 0;
  return {
    calls,
    maxInflight: () => maxInflight,
    async streamChat() {
      return err(domainError(REASON.gatewayFailed, "unused"));
    },
    async extractVision(request) {
      const index = calls.length;
      calls.push(request);
      inflight += 1;
      maxInflight = Math.max(maxInflight, inflight);
      await Promise.resolve();
      inflight -= 1;
      return ok({ rawText: raws[index] ?? "{}" });
    },
  };
}

function pdfOf(total: number, failAt?: number): PdfPagePort & { rendered: number[]; paths: string[] } {
  const rendered: number[] = [];
  const paths: string[] = [];
  return {
    rendered,
    paths,
    async getPageCount(relPath) {
      paths.push(relPath);
      return ok(total);
    },
    async renderPageToJpeg(relPath, pageNumber) {
      paths.push(relPath);
      if (failAt === pageNumber) {
        return err(domainError(REASON.gatewayFailed, "render"));
      }
      rendered.push(pageNumber);
      return ok(new Uint8Array([pageNumber]));
    },
  };
}

describe("receipt extraction", () => {
  it("reads one to five images in parallel and does not post them", async () => {
    const book = personalBook();
    const before = must(book.store.listEntries(book.ctx.actor, book.ws.id)).length;
    const gateway = visionGateway([personalRaw("甲"), personalRaw("乙"), personalRaw("丙"), personalRaw("丁"), personalRaw("戊")]);
    const images = ["甲", "乙", "丙", "丁", "戊"].map((merchant) => ({ mimeType: "image/jpeg", base64: merchant }));
    const result = await extractReceiptImages({
      requestId: "req-img",
      workspaceType: "personal",
      images,
      gateway,
      logger: book.ctx.logger,
    });
    expect(gateway.maxInflight()).toBe(5);
    expect(gateway.calls).toHaveLength(5);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.drafts.map((draft) => (draft.schema === "personal" ? draft.merchant : ""))).toEqual(["甲", "乙", "丙", "丁", "戊"]);
      const first = result.value.drafts[0];
      expect(first?.schema).toBe("personal");
      if (first?.schema === "personal") {
        expect(first.txDate).toBe("2026-12-01");
        expect(first.amountMinor).toBe(1280);
        expect(first.currency).toBe("CNY");
        expect(first.categoryHint).toBe("餐饮");
      }
    }
    expect(must(book.store.listEntries(book.ctx.actor, book.ws.id))).toHaveLength(before);
    const source = readFileSync(fileURLToPath(new URL("../src/application/assistant/extractReceipts.ts", import.meta.url)), "utf8");
    expect(source.includes("insertEntry")).toBe(false);
    expect(source.includes("LedgerStore")).toBe(false);
  });

  it("rejects a sixth image before any gateway call", async () => {
    const captured = capture(actor("owner", ["ws-p"]));
    const gateway = visionGateway([]);
    const images = [1, 2, 3, 4, 5, 6].map((id) => ({ mimeType: "image/jpeg", base64: String(id) }));
    const result = await extractReceiptImages({
      requestId: "req-six",
      workspaceType: "personal",
      images,
      gateway,
      logger: captured.ctx.logger,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.reasonCode).toBe(REASON.visionRejected);
    }
    expect(gateway.calls).toHaveLength(0);
  });

  it("renders every page of a short PDF and only the chosen pages of a long one", async () => {
    const book = personalBook();
    const before = must(book.store.listEntries(book.ctx.actor, book.ws.id)).length;
    const shortPdf = pdfOf(3);
    const shortVision = visionGateway([personalRaw("短"), personalRaw("短"), personalRaw("短")]);
    const short = await extractPdfReceipts({
      requestId: "req-pdf-short",
      workspaceType: "personal",
      relPath: REL,
      pdf: shortPdf,
      gateway: shortVision,
      logger: book.ctx.logger,
    });
    expect(short.ok && short.value.needsUserSelection).toBe(false);
    expect(shortPdf.rendered).toEqual([1, 2, 3]);
    expect(shortVision.calls).toHaveLength(3);
    expect(short.ok && short.value.relPath).toBe(REL);
    expect(shortPdf.paths.every((path) => path === REL)).toBe(true);

    const longPdf = pdfOf(8);
    const longVision = visionGateway([]);
    const unselected = await extractPdfReceipts({
      requestId: "req-pdf-ask",
      workspaceType: "personal",
      relPath: REL,
      pdf: longPdf,
      gateway: longVision,
      logger: book.ctx.logger,
    });
    expect(unselected.ok).toBe(true);
    if (unselected.ok) {
      expect(unselected.value.needsUserSelection).toBe(true);
      expect(unselected.value.suggestedPages).toEqual([1, 8]);
      expect(unselected.value.relPath).toBe(REL);
      expect(unselected.value.drafts).toEqual([]);
    }
    expect(longPdf.rendered).toEqual([]);
    expect(longVision.calls).toHaveLength(0);

    const pickedPdf = pdfOf(8);
    const pickedVision = visionGateway([personalRaw("二"), personalRaw("五")]);
    const picked = await extractPdfReceipts({
      requestId: "req-pdf-pick",
      workspaceType: "personal",
      relPath: REL,
      requestedPages: [2, 5],
      pdf: pickedPdf,
      gateway: pickedVision,
      logger: book.ctx.logger,
    });
    expect(pickedPdf.rendered).toEqual([2, 5]);
    expect(pickedVision.calls).toHaveLength(2);
    expect(picked.ok && picked.value.relPath).toBe(REL);
    expect(pickedPdf.paths.every((path) => path === REL)).toBe(true);
    const done = book.lines.filter((line) => line.includes("pdf_render_done"));
    expect(done.some((line) => line.includes("total_pages=8") && line.includes("selected_count=2"))).toBe(true);
    expect(must(book.store.listEntries(book.ctx.actor, book.ws.id))).toHaveLength(before);
  });

  it("flags a company invoice whose net plus tax does not equal gross", async () => {
    const book = personalBook();
    const before = must(book.store.listEntries(book.ctx.actor, book.ws.id)).length;
    const gateway = visionGateway([companyRaw(100)]);
    const result = await extractReceiptImages({
      requestId: "req-tax",
      workspaceType: "company",
      images: [{ mimeType: "image/jpeg", base64: "tax" }],
      gateway,
      logger: book.ctx.logger,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const draft = result.value.drafts[0];
      expect(draft?.schema).toBe("company");
      if (draft?.schema === "company") {
        expect(draft.totalsMismatch).toBe(true);
        expect(draft.warning).toContain("价税合计");
        expect(draft.netMinor).toBe(100);
        expect(draft.taxMinor).toBe(13);
        expect(draft.grossMinor).toBe(100);
      }
    }
    expect(must(book.store.listEntries(book.ctx.actor, book.ws.id))).toHaveLength(before);
  });

  it("logs pdf_render_failed and does not call vision when rendering throws a result", async () => {
    const captured = capture(actor("owner", ["ws-p"]), "req-render");
    const pdf = pdfOf(2, 1);
    const gateway = visionGateway([personalRaw("不会发生")]);
    const result = await extractPdfReceipts({
      requestId: "req-render",
      workspaceType: "personal",
      relPath: REL,
      pdf,
      gateway,
      logger: captured.ctx.logger,
    });
    expect(result.ok).toBe(false);
    expect(gateway.calls).toHaveLength(0);
    expect(captured.lines.some((line) => line.includes("pdf_render_failed") && line.includes("total_pages=2") && line.includes("selected_count=2"))).toBe(true);
  });
});
