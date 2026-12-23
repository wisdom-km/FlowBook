import { describe, expect, it } from "vitest";
import { TAX_TEMPLATES, calculateTaxBreakdown, postStandard, verifyInvoiceTotals } from "../src/index";
import { DAY, PERIOD, code, must, personalBook } from "./ledgerFixture";

describe("invoice tax", () => {
  it("calculates preset tax templates in basis points (AC-05)", () => {
    expect(TAX_TEMPLATES.map((item) => item.taxRateBps)).toEqual([0, 100, 300, 600, 900, 1300]);
    for (const template of TAX_TEMPLATES) {
      const tax = must(calculateTaxBreakdown(10_000, template.taxRateBps));
      expect(tax.taxMinor).toBe(template.taxRateBps);
      expect(tax.grossMinor).toBe(10_000 + template.taxRateBps);
      expect(code(verifyInvoiceTotals(tax.netMinor, tax.taxMinor, tax.grossMinor))).toBe("ok");
    }
    expect(must(calculateTaxBreakdown(50, 100)).taxMinor).toBe(1);
  });

  it("rejects an invoice whose net plus tax does not equal gross (AC-05)", () => {
    const mismatch = verifyInvoiceTotals(10_000, 600, 10_601);
    expect(code(mismatch)).toBe("invoice_totals_mismatch");
    const book = personalBook();
    const posted = postStandard(book.store, book.ctx, {
      entryId: "tax-bad",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "invoice",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 10_600,
      netMinor: 10_000,
      taxMinor: 600,
      grossMinor: 10_601,
      taxRateBps: 600,
    });
    expect(code(posted)).toBe("invoice_totals_mismatch");
    expect(book.store.inspect().entries).toHaveLength(0);
    const accepted = must(
      postStandard(book.store, book.ctx, {
        entryId: "tax-ok",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "invoice",
        categoryKind: "expense",
        categoryId: null,
        paymentAccountId: "cash",
        categoryAccountId: "spend",
        amountMinor: 10_600,
        netMinor: 10_000,
        taxMinor: 600,
        grossMinor: 10_600,
        taxRateBps: 600,
      }),
    );
    const category = book.store.inspect().lines.find((line) => line.entryId === accepted.id && line.accountId === "spend");
    expect(category?.taxAmountMinor).toBe(600);
    expect(category?.taxRateBps).toBe(600);
  });
});
