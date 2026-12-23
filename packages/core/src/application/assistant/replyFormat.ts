export type FormatBlock =
  | { readonly kind: "paragraph"; readonly text: string; readonly bolds: readonly string[] }
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "ul"; readonly items: readonly string[] }
  | { readonly kind: "ol"; readonly items: readonly string[] }
  | { readonly kind: "callout"; readonly text: string }
  | { readonly kind: "divider" };

export interface FoldedCards<T> {
  readonly visible: readonly T[];
  readonly visibleCount: number;
  readonly hiddenCount: number;
}

const HASH_HEADING = /^#{1,6}\s+(.+)$/;
const WHOLE_BOLD = /^\*\*([^*]+)\*\*$/;
const UNORDERED = /^[-*]\s+(.+)$/;
const ORDERED = /^\d+\.\s+(.+)$/;
const CALLOUT = /^(?:提示[:：]\s*|>\s*)(.+)$/;
const DIVIDER = /^(?:---|___|\*\*\*)$/;
const BOLD_SPAN = /\*\*([^*]+)\*\*/g;

function headingText(line: string): string | null {
  const hashed = HASH_HEADING.exec(line);
  if (hashed?.[1] !== undefined) {
    return hashed[1];
  }
  const bold = WHOLE_BOLD.exec(line);
  if (bold?.[1] !== undefined) {
    return bold[1];
  }
  return null;
}

function boldsIn(line: string): string[] {
  const found: string[] = [];
  for (const match of line.matchAll(BOLD_SPAN)) {
    if (match[1] !== undefined) {
      found.push(match[1]);
    }
  }
  return found;
}

function takeList(lines: readonly string[], start: number, pattern: RegExp): { readonly items: string[]; readonly next: number } {
  const items: string[] = [];
  let index = start;
  while (index < lines.length) {
    const matched = pattern.exec((lines[index] ?? "").trim());
    if (matched?.[1] === undefined) {
      break;
    }
    items.push(matched[1]);
    index += 1;
  }
  return { items, next: index };
}

export function parseReplyBlocks(source: string): readonly FormatBlock[] {
  const blocks: FormatBlock[] = [];
  const lines = source.split(/\r?\n/);
  let index = 0;
  while (index < lines.length) {
    const trimmed = (lines[index] ?? "").trim();
    if (trimmed.length === 0) {
      index += 1;
      continue;
    }
    if (DIVIDER.test(trimmed)) {
      blocks.push({ kind: "divider" });
      index += 1;
      continue;
    }
    const callout = CALLOUT.exec(trimmed);
    if (callout?.[1] !== undefined) {
      blocks.push({ kind: "callout", text: callout[1] });
      index += 1;
      continue;
    }
    const heading = headingText(trimmed);
    if (heading !== null) {
      blocks.push({ kind: "heading", text: heading });
      index += 1;
      continue;
    }
    if (UNORDERED.test(trimmed)) {
      const list = takeList(lines, index, UNORDERED);
      blocks.push({ kind: "ul", items: list.items });
      index = list.next;
      continue;
    }
    if (ORDERED.test(trimmed)) {
      const list = takeList(lines, index, ORDERED);
      blocks.push({ kind: "ol", items: list.items });
      index = list.next;
      continue;
    }
    blocks.push({ kind: "paragraph", text: trimmed, bolds: boldsIn(trimmed) });
    index += 1;
  }
  return blocks;
}

export function foldDraftCards<T>(cards: readonly T[]): FoldedCards<T> {
  if (cards.length > 4) {
    return { visible: cards.slice(0, 4), visibleCount: 4, hiddenCount: cards.length - 4 };
  }
  return { visible: cards, visibleCount: cards.length, hiddenCount: 0 };
}
