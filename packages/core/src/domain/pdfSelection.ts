import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";

const MAX_SELECTED_PAGES = 5;

export interface PdfPagePlan {
  readonly totalPages: number;
  readonly selectedPages: readonly number[];
  readonly needsUserSelection: boolean;
  readonly suggestedPages: readonly number[];
  readonly relPath: string | null;
}

function pagesThrough(total: number): number[] {
  const pages: number[] = [];
  for (let page = 1; page <= total; page += 1) {
    pages.push(page);
  }
  return pages;
}

function reject(message: string): Result<never, DomainError> {
  return err(domainError(REASON.pageSelectionRejected, message));
}

export function planPdfPageSelection(
  totalPages: number,
  requestedPages?: readonly number[],
  relPath?: string,
): Result<PdfPagePlan, DomainError> {
  if (!Number.isSafeInteger(totalPages) || totalPages <= 0) {
    return reject("PDF 页数必须是大于 0 的整数。见 PRD.md AC-14。");
  }
  const keptPath = relPath === undefined ? null : relPath;
  if (totalPages <= MAX_SELECTED_PAGES) {
    const pages = pagesThrough(totalPages);
    return ok({
      totalPages,
      selectedPages: pages,
      needsUserSelection: false,
      suggestedPages: pages,
      relPath: keptPath,
    });
  }
  const suggestedPages = [1, totalPages];
  if (requestedPages === undefined) {
    return ok({
      totalPages,
      selectedPages: suggestedPages,
      needsUserSelection: true,
      suggestedPages,
      relPath: keptPath,
    });
  }
  const unique = new Set<number>();
  for (const page of requestedPages) {
    if (!Number.isSafeInteger(page) || page < 1 || page > totalPages) {
      return reject("所选页码必须落在 1 到总页数之间。见 PRD.md AC-14。");
    }
    unique.add(page);
  }
  if (unique.size === 0 || unique.size > MAX_SELECTED_PAGES) {
    return reject("超过 5 页的 PDF 最多选择 5 页，且不能为空。见 PRD.md AC-14。");
  }
  const selectedPages = [...unique].sort((left, right) => left - right);
  return ok({
    totalPages,
    selectedPages,
    needsUserSelection: false,
    suggestedPages,
    relPath: keptPath,
  });
}
