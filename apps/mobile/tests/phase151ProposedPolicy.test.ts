import { expect, it } from "vitest";

// Design fixture only. The app does not import this module and has no private-vault implementation yet.
type Context = { owner: string; space: "main" | "test"; epoch: number; book: string; period: string };
type ApprovedPage = {
  page: number; owner: string; space: Context["space"]; book: string | null; period: string | null;
  entry: string | null; cents: number; classification: "company" | "private" | "mixed" | "unknown";
  approvalRevision: number | null; sanitized: boolean; receiptExportAllowed: boolean;
};

const company: Context = { owner: "s151-owner", space: "main", epoch: 1, book: "company-a", period: "2026-12" };
const pages: ApprovedPage[] = [
  [1, null, null, null, 0, "private", null, false, false],
  [2, "company-a", "2026-12", "e-2", 26800, "company", 1, true, true],
  [3, "company-a", "2026-12", "e-3", 45000, "company", 1, true, true],
  [4, "company-a", "2026-11", "e-4", 8800, "company", 1, true, true],
  [5, "company-a", "2026-12", null, 0, "mixed", null, false, false],
  [6, null, null, null, 0, "unknown", null, false, false],
].map(([page, book, period, entry, cents, classification, approvalRevision, sanitized, receiptExportAllowed]) => ({
  page, book, period, entry, cents, classification, approvalRevision, sanitized, receiptExportAllowed,
  owner: "s151-owner", space: "main",
} as ApprovedPage));

function preview(context: Context, records: readonly ApprovedPage[]) {
  return records.filter(row => row.owner === context.owner && row.space === context.space && row.book === context.book &&
    row.period === context.period && row.classification === "company" && row.entry !== null && row.approvalRevision !== null &&
    row.sanitized && row.receiptExportAllowed);
}

function confirm(snapshot: Context, context: Context, expected: readonly ApprovedPage[], live: readonly ApprovedPage[]): boolean {
  if (snapshot.epoch !== context.epoch || snapshot.owner !== context.owner || snapshot.space !== context.space ||
      snapshot.book !== context.book || snapshot.period !== context.period || expected.length === 0) return false;
  const key = (rows: readonly ApprovedPage[]) => rows.map(row => `${row.page}:${row.entry}:${row.approvalRevision}`).sort().join(",");
  return key(expected) === key(preview(context, live));
}
function subtotal(rows: readonly ApprovedPage[]): number {
  return [...new Map(rows.map(row => [row.entry, row.cents])).values()].reduce((sum, cents) => sum + cents, 0);
}

it("accepts only the documented company pages per accounting period", () => {
  const dec = preview(company, pages);
  const nov = preview({ ...company, period: "2026-11" }, pages);
  expect(dec.map(row => row.page)).toEqual([2, 3]);
  expect(nov.map(row => row.page)).toEqual([4]);
  expect(subtotal(dec)).toBe(71800);
  expect(subtotal(nov)).toBe(8800);
  expect(subtotal([...dec, dec[0]!])).toBe(71800);
});

it("requires reapproval on revoked, changed, cross-book and cross-generation previews", () => {
  const original = preview(company, pages);
  expect(confirm(company, company, original, pages)).toBe(true);
  for (const context of [
    { ...company, book: "company-b" }, { ...company, owner: "different-owner" },
    { ...company, epoch: 2 }, { ...company, period: "2026-11" }, { ...company, space: "test" as const },
  ]) expect(confirm(company, context, original, pages)).toBe(false);
  for (const patch of [{ approvalRevision: null }, { approvalRevision: 2 }, { sanitized: false }, { receiptExportAllowed: false }]) {
    const live = pages.map(row => row.page === 2 ? { ...row, ...patch } : row);
    expect(confirm(company, company, original, live)).toBe(false);
  }
});

it("requires both ownership review and a separate company copy for legacy or mixed records", () => {
  const uncertain: ApprovedPage = { ...pages[1]!, page: 99, classification: "unknown", approvalRevision: null };
  expect(preview(company, [uncertain])).toEqual([]);
  const mixed = { ...pages[4]!, entry: "e-mixed", cents: 4200, sanitized: true, approvalRevision: 2, receiptExportAllowed: true };
  expect(preview(company, [mixed])).toEqual([]);
  const separatelyIssued = { ...mixed, page: 1, classification: "company" as const };
  expect(subtotal(preview(company, [separatelyIssued]))).toBe(4200);
  expect(4200 + 1800).toBe(6000);
});
