import { decodeText, unpackZip } from "../backup/zipArchive";

const SHEET = "xl/worksheets/sheet1.xml";
const SHARED = "xl/sharedStrings.xml";

function decodeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function allText(xml: string): string {
  let text = "";
  for (const match of xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
    text += match[1] ?? "";
  }
  return text;
}

function sharedStrings(xml: string): string[] {
  const items: string[] = [];
  for (const match of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    items.push(decodeXml(allText(match[1] ?? "")));
  }
  return items;
}

function attr(source: string, name: string): string {
  const found = new RegExp(`\\b${name}="([^"]*)"`).exec(source);
  return found?.[1] ?? "";
}

function integer(value: string): number {
  if (!/^\d+$/.test(value)) {
    return -1;
  }
  let total = 0;
  for (const char of value) {
    total = total * 10 + (char.charCodeAt(0) - 48);
  }
  return total;
}

function columnNumber(ref: string): number {
  let total = 0;
  for (const char of ref) {
    const code = char.charCodeAt(0);
    if (code < 65 || code > 90) {
      break;
    }
    total = total * 26 + (code - 64);
  }
  return total - 1;
}

function rowNumber(ref: string): number {
  let digits = "";
  for (const char of ref) {
    const code = char.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      digits += char;
    }
  }
  return integer(digits);
}

function cellText(kind: string, inner: string, shared: readonly string[]): string {
  if (kind === "inlineStr") {
    return decodeXml(allText(inner));
  }
  const value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "";
  if (kind === "s") {
    return shared[integer(value)] ?? "";
  }
  return decodeXml(value);
}

function rowsFromSheet(xml: string, shared: readonly string[]): string[][] {
  const table = new Map<number, string[]>();
  for (const match of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = match[1] ?? "";
    const ref = attr(attrs, "r");
    const row = rowNumber(ref);
    const column = columnNumber(ref);
    if (row <= 0 || column < 0) {
      continue;
    }
    const line = table.get(row) ?? [];
    while (line.length <= column) {
      line.push("");
    }
    line[column] = cellText(attr(attrs, "t"), match[2] ?? "", shared);
    table.set(row, line);
  }
  return [...table.keys()].sort((left, right) => left - right).map((index) => table.get(index) ?? []);
}

export class XlsxBillReader {
  readRows(bytes: Uint8Array): string[][] {
    const unpacked = unpackZip(bytes);
    if (!unpacked.ok) {
      throw new Error(unpacked.error.message);
    }
    const sheet = unpacked.value[SHEET];
    if (!sheet) {
      throw new Error("工作表缺少 xl/worksheets/sheet1.xml。");
    }
    const sharedFile = unpacked.value[SHARED];
    const shared = sharedFile ? sharedStrings(decodeText(sharedFile)) : [];
    return rowsFromSheet(decodeText(sheet), shared);
  }
}
