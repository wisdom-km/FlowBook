export type FormatBlock =
  | { readonly kind: "paragraph"; readonly text: string; readonly bolds: readonly string[] }
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "ul"; readonly items: readonly string[] }
  | { readonly kind: "ol"; readonly items: readonly { readonly number: string; readonly text: string }[] }
  | { readonly kind: "callout"; readonly text: string }
  | { readonly kind: "divider" }
  | { readonly kind: "spacer" };

export interface FoldedCards<T> {
  readonly visible: readonly T[];
  readonly visibleCount: number;
  readonly hiddenCount: number;
}

const HASH_HEADING = /^#{1,6}\s+(.+)$/;
const WHOLE_BOLD = /^\*\*([^*]+)\*\*$/;
const UNORDERED = /^(?:-\s+|\*\s+|·\s+|•\s+)(.+)$/;
const ORDERED = /^(\d+)(?:\.\s+|[、)]\s*)(.+)$/;
const CALLOUT = /^(?:>\s*|＞\s*|提示[:：]\s*)(.+)$/;
const DIVIDER = /^(?:---|___|\*\*\*)$/;
const BOLD_SPAN = /\*\*([^*]+)\*\*/g;

function boldClosed(text: string): boolean {
  if (!text.endsWith("**")) {
    return false;
  }
  let open = false;
  let index = 0;
  while (index < text.length) {
    if (text.startsWith("**", index)) {
      open = !open;
      index += 2;
    } else {
      index += 1;
    }
  }
  return !open;
}

/** Drops a trailing or unclosed star so a streaming reply does not flash a bare marker. */
export function stripDanglingStars(text: string): string {
  let value = text;
  while (value.endsWith("*") && !boldClosed(value)) {
    value = value.endsWith("**") ? value.slice(0, -2) : value.slice(0, -1);
  }
  const markers = value.split("**").length - 1;
  if (markers % 2 === 1) {
    const at = value.lastIndexOf("**");
    value = `${value.slice(0, at)}${value.slice(at + 2)}`;
  }
  return value;
}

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

function shortHeading(line: string): string | null {
  const count = Array.from(line).length;
  if (count > 0 && count <= 16 && (line.endsWith(":") || line.endsWith("："))) {
    return line;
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

function takeList(lines: readonly string[], start: number, pattern: RegExp, group: number): { readonly items: string[]; readonly next: number } {
  const items: string[] = [];
  let index = start;
  while (index < lines.length) {
    const matched = pattern.exec(stripDanglingStars((lines[index] ?? "").trim()));
    const body = matched?.[group];
    if (body === undefined) {
      break;
    }
    items.push(stripDanglingStars(body).trim());
    index += 1;
  }
  return { items, next: index };
}

function takeOrdered(lines: readonly string[], start: number): { readonly items: { readonly number: string; readonly text: string }[]; readonly next: number } {
  const items: { readonly number: string; readonly text: string }[] = [];
  let index = start;
  while (index < lines.length) {
    const matched = ORDERED.exec(stripDanglingStars((lines[index] ?? "").trim()));
    const number = matched?.[1];
    const body = matched?.[2];
    if (number === undefined || body === undefined) {
      break;
    }
    items.push({ number, text: stripDanglingStars(body).trim() });
    index += 1;
  }
  return { items, next: index };
}

export function parseReplyBlocks(source: string): readonly FormatBlock[] {
  const blocks: FormatBlock[] = [];
  const lines = source.split(/\r?\n/);
  let index = 0;
  while (index < lines.length) {
    const raw = (lines[index] ?? "").trim();
    if (raw.length === 0 || DIVIDER.test(raw)) {
      const last = blocks[blocks.length - 1];
      if (DIVIDER.test(raw)) {
        blocks.push({ kind: "divider" });
      } else if (last !== undefined && last.kind !== "spacer") {
        blocks.push({ kind: "spacer" });
      }
      index += 1;
      continue;
    }
    const trimmed = stripDanglingStars(raw).trim();
    if (trimmed.length === 0) {
      const last = blocks[blocks.length - 1];
      if (last !== undefined && last.kind !== "spacer") {
        blocks.push({ kind: "spacer" });
      }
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
      const list = takeList(lines, index, UNORDERED, 1);
      blocks.push({ kind: "ul", items: list.items });
      index = list.next;
      continue;
    }
    if (ORDERED.test(trimmed)) {
      const list = takeOrdered(lines, index);
      blocks.push({ kind: "ol", items: list.items });
      index = list.next;
      continue;
    }
    const colon = shortHeading(trimmed);
    if (colon !== null) {
      blocks.push({ kind: "heading", text: colon });
      index += 1;
      continue;
    }
    blocks.push({ kind: "paragraph", text: trimmed, bolds: boldsIn(trimmed) });
    index += 1;
  }
  while (blocks[blocks.length - 1]?.kind === "spacer") {
    blocks.pop();
  }
  return blocks;
}

export function foldDraftCards<T>(cards: readonly T[]): FoldedCards<T> {
  if (cards.length > 4) {
    return { visible: cards.slice(0, 4), visibleCount: 4, hiddenCount: cards.length - 4 };
  }
  return { visible: cards, visibleCount: cards.length, hiddenCount: 0 };
}
