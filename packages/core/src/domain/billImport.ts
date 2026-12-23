export interface MerchantMemory {
  readonly merchantKey: string;
  readonly categoryId: string;
}

export interface NamedCategory {
  readonly id: string;
  readonly name: string;
}

export type BillSource = "wechat" | "alipay";
export type BillDirection = "in" | "out";

export interface BillLine {
  readonly source: BillSource;
  readonly fingerprint: string;
  readonly txDate: string;
  readonly direction: BillDirection;
  readonly amountMinor: number;
  readonly counterparty: string;
  readonly title: string;
  readonly entryKind: "standard" | "transfer";
  readonly categoryId: string | null;
  readonly status: "ready" | "skipped";
  readonly skipCause: "not_settled" | "duplicate" | "bad_amount" | null;
}

export interface BillPreview {
  readonly added: number;
  readonly transfer: number;
  readonly skipped: number;
  readonly lines: readonly BillLine[];
}

export interface BillParseOptions {
  readonly merchantOverrides?: readonly MerchantMemory[];
  readonly categories?: readonly NamedCategory[];
  readonly existingFingerprints?: readonly string[];
}

const TRANSFER_WORDS = ["提现", "充值", "还卡", "还款", "零钱通", "余额宝"] as const;
const CATEGORY_WORDS: readonly (readonly [string, readonly string[]])[] = [
  ["餐饮", ["美团", "饿了么", "餐饮", "星巴克", "咖啡"]],
  ["交通", ["滴滴", "地铁", "公交", "交通"]],
  ["工资", ["工资", "薪酬"]],
];

function digits(value: string): number {
  let total = 0;
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 48 || code > 57) {
      throw new Error("金额含有非数字。");
    }
    total = total * 10 + (code - 48);
    if (!Number.isSafeInteger(total)) {
      throw new Error("金额超出安全整数。");
    }
  }
  return total;
}

export function parseAmountMinor(raw: string): number {
  let body = raw.trim().replace(/[¥￥\s]/g, "").replace(/,/g, "");
  if (body.length === 0) {
    throw new Error("金额是空的。");
  }
  let sign = 1;
  if (body.startsWith("-")) {
    sign = -1;
    body = body.slice(1);
  } else if (body.startsWith("+")) {
    body = body.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(body)) {
    throw new Error("金额无法按整数分解析。");
  }
  const dot = body.indexOf(".");
  const yuan = dot === -1 ? body : body.slice(0, dot);
  const frac = dot === -1 ? "" : body.slice(dot + 1);
  if (frac.length > 2) {
    throw new Error("金额小数超过两位。");
  }
  const minor = digits(`${yuan}${frac.padEnd(2, "0")}`.replace(/^0+(?=\d)/, ""));
  return sign < 0 ? -minor : minor;
}

export function parseCsv(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? "";
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") {
        index += 1;
      }
      row.push(cell);
      cell = "";
      if (row.some((item) => item.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
      continue;
    }
    cell += char;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((item) => item.trim().length > 0)) {
      rows.push(row);
    }
  }
  return rows;
}

function norm(value: string): string {
  return value.replace(/\uFEFF/g, "").trim().replace(/\s+/g, "").replace(/（/g, "(").replace(/）/g, ")");
}

function column(header: readonly string[], names: readonly string[]): number {
  for (const name of names) {
    const found = header.findIndex((cell) => cell === name || cell.includes(name));
    if (found >= 0) {
      return found;
    }
  }
  return -1;
}

function detectSource(header: readonly string[]): BillSource | null {
  if (header.some((cell) => cell.includes("交易单号"))) {
    return "wechat";
  }
  if (header.some((cell) => cell.includes("交易订单号") || cell.includes("交易号"))) {
    return "alipay";
  }
  return null;
}

function isHeader(row: readonly string[]): boolean {
  const cells = row.map(norm);
  const hasTime = cells.some(
    (cell) => cell.includes("交易时间") || cell.includes("付款时间") || cell.includes("交易创建时间"),
  );
  const hasAmount = cells.some((cell) => cell.includes("金额"));
  return hasTime && hasAmount && detectSource(cells) !== null;
}

function closed(status: string): boolean {
  return status.includes("交易关闭") || status.includes("失败") || status.includes("已全额退款");
}

function transferText(typeName: string, title: string, counterparty: string): boolean {
  const haystack = `${typeName}${title}${counterparty}`;
  return TRANSFER_WORDS.some((word) => haystack.includes(word));
}

function directionOf(raw: string, transfer: boolean, haystack: string): BillDirection {
  const trimmed = raw.trim();
  if (raw.includes("不计") || trimmed.length === 0 || trimmed === "/") {
    if (transfer && (haystack.includes("充值") || haystack.includes("转入"))) {
      return "in";
    }
    return "out";
  }
  if (raw.includes("收")) {
    return "in";
  }
  return "out";
}

function dateOf(raw: string): string | null {
  const iso = raw.match(/(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (!iso) {
    return null;
  }
  return `${iso[1]}-${iso[2]}-${iso[3]}`;
}

function categoryFor(
  counterparty: string,
  title: string,
  overrides: readonly MerchantMemory[],
  categories: readonly NamedCategory[],
): string | null {
  const exact = overrides.find((item) => item.merchantKey === counterparty || item.merchantKey === title);
  if (exact) {
    return exact.categoryId;
  }
  const fuzzy = overrides.find(
    (item) => item.merchantKey.length > 0 && (counterparty.includes(item.merchantKey) || title.includes(item.merchantKey)),
  );
  if (fuzzy) {
    return fuzzy.categoryId;
  }
  const haystack = `${counterparty} ${title}`;
  for (const [name, words] of CATEGORY_WORDS) {
    if (words.some((word) => haystack.includes(word))) {
      return categories.find((item) => item.name === name)?.id ?? null;
    }
  }
  return null;
}

function cellAt(row: readonly string[], index: number): string {
  if (index < 0) {
    return "";
  }
  return (row[index] ?? "").trim();
}

function readyLine(
  source: BillSource,
  orderId: string,
  txDate: string,
  direction: BillDirection,
  amountMinor: number,
  counterparty: string,
  title: string,
  entryKind: "standard" | "transfer",
  categoryId: string | null,
): BillLine {
  const fingerprint = orderId.length > 0
    ? `${source}:${orderId}`
    : `${source}|${txDate}|${direction}|${amountMinor}|${counterparty}`;
  return {
    source,
    fingerprint,
    txDate,
    direction,
    amountMinor: amountMinor < 0 ? -amountMinor : amountMinor,
    counterparty,
    title,
    entryKind,
    categoryId,
    status: "ready",
    skipCause: null,
  };
}

export function parseBillRows(rows: readonly (readonly string[])[], options: BillParseOptions = {}): BillLine[] {
  const headerIndex = rows.findIndex(isHeader);
  if (headerIndex < 0) {
    return [];
  }
  const header = (rows[headerIndex] ?? []).map(norm);
  const source = detectSource(header);
  if (!source) {
    return [];
  }
  const timeCol = column(header, ["付款时间", "交易创建时间", "交易时间"]);
  const typeCol = column(header, ["交易类型", "交易分类", "类型"]);
  const partyCol = column(header, ["交易对方"]);
  const titleCol = column(header, ["商品名称", "商品"]);
  const flowCol = column(header, ["收/支"]);
  const amountCol = column(header, ["金额(元)", "金额"]);
  const statusCol = column(header, ["当前状态", "交易状态"]);
  const idCol = column(header, ["交易订单号", "交易单号", "交易号"]);
  const overrides = options.merchantOverrides ?? [];
  const categories = options.categories ?? [];
  const seen = new Set(options.existingFingerprints ?? []);
  const lines: BillLine[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const status = cellAt(row, statusCol);
    const counterparty = cellAt(row, partyCol);
    const title = cellAt(row, titleCol);
    const typeName = cellAt(row, typeCol);
    const txDate = dateOf(cellAt(row, timeCol));
    if (!txDate) {
      continue;
    }
    if (closed(status)) {
      const skipped = readyLine(source, cellAt(row, idCol), txDate, "out", 0, counterparty, title, "standard", null);
      lines.push({ ...skipped, amountMinor: 0, status: "skipped", skipCause: "not_settled" });
      continue;
    }
    let amountMinor = 0;
    try {
      amountMinor = parseAmountMinor(cellAt(row, amountCol));
    } catch (error) {
      if (!(error instanceof Error)) {
        throw error;
      }
      const skipped = readyLine(source, cellAt(row, idCol), txDate, "out", 0, counterparty, title, "standard", null);
      lines.push({ ...skipped, status: "skipped", skipCause: "bad_amount" });
      continue;
    }
    if (amountMinor === 0) {
      continue;
    }
    const haystack = `${typeName}${title}${counterparty}`;
    const transfer = transferText(typeName, title, counterparty);
    const direction = directionOf(cellAt(row, flowCol), transfer, haystack);
    const absolute = amountMinor < 0 ? -amountMinor : amountMinor;
    const line = readyLine(
      source,
      cellAt(row, idCol),
      txDate,
      direction,
      absolute,
      counterparty,
      title,
      transfer ? "transfer" : "standard",
      transfer ? null : categoryFor(counterparty, title, overrides, categories),
    );
    if (seen.has(line.fingerprint)) {
      lines.push({ ...line, status: "skipped", skipCause: "duplicate" });
      continue;
    }
    seen.add(line.fingerprint);
    lines.push(line);
  }
  return lines;
}

export function parseBillCsv(text: string, options: BillParseOptions = {}): BillLine[] {
  return parseBillRows(parseCsv(text), options);
}

export function summarizeBills(lines: readonly BillLine[]): BillPreview {
  let added = 0;
  let transfer = 0;
  let skipped = 0;
  for (const line of lines) {
    if (line.status === "skipped") {
      skipped += 1;
      continue;
    }
    if (line.entryKind === "transfer") {
      transfer += 1;
    } else {
      added += 1;
    }
  }
  return { added, transfer, skipped, lines };
}
