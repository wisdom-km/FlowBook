import { describe, expect, it } from "vitest";
import { planPdfPageSelection } from "../src/index";
import { code, must } from "./ledgerFixture";

describe("pdf page selection", () => {
  it("selects every page when the file has at most five pages (AC-14)", () => {
    const three = must(planPdfPageSelection(3, [2], "files/a.pdf"));
    expect(three.needsUserSelection).toBe(false);
    expect(three.selectedPages).toEqual([1, 2, 3]);
    expect(three.relPath).toBe("files/a.pdf");
    const five = must(planPdfPageSelection(5));
    expect(five.selectedPages).toEqual([1, 2, 3, 4, 5]);
    expect(five.needsUserSelection).toBe(false);
    expect(five.relPath).toBeNull();
  });

  it("asks for a page choice and suggests the first and last page (AC-14)", () => {
    const plan = must(planPdfPageSelection(8, undefined, "files/long.pdf"));
    expect(plan.needsUserSelection).toBe(true);
    expect(plan.suggestedPages).toEqual([1, 8]);
    expect(plan.selectedPages).toEqual([1, 8]);
    expect(plan.suggestedPages.length).toBeLessThanOrEqual(5);
    expect(plan.relPath).toBe("files/long.pdf");
  });

  it("accepts a deduped ascending manual selection of at most five pages (AC-14)", () => {
    const plan = must(planPdfPageSelection(12, [3, 1, 3, 2], "files/long.pdf"));
    expect(plan.needsUserSelection).toBe(false);
    expect(plan.selectedPages).toEqual([1, 2, 3]);
    expect(plan.relPath).toBe("files/long.pdf");
  });

  it("rejects an empty file, too many pages, and pages outside the file (AC-14)", () => {
    expect(code(planPdfPageSelection(0))).toBe("page_selection_rejected");
    expect(code(planPdfPageSelection(-1))).toBe("page_selection_rejected");
    const tooMany = planPdfPageSelection(9, [1, 2, 3, 4, 5, 6]);
    const low = planPdfPageSelection(9, [0, 1]);
    const high = planPdfPageSelection(9, [10]);
    const empty = planPdfPageSelection(9, []);
    expect(code(tooMany)).toBe("page_selection_rejected");
    expect(code(low)).toBe("page_selection_rejected");
    expect(code(high)).toBe("page_selection_rejected");
    expect(code(empty)).toBe("page_selection_rejected");
    if (!tooMany.ok) {
      expect(tooMany.error.message).toContain("5");
    }
    if (!high.ok) {
      expect(high.error.message).toContain("1");
    }
  });
});
