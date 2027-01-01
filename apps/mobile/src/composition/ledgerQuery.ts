import { ASSISTANT_PERSONAL_SOURCE } from "@flowbook/core";
import {
  entryDebitBase,
  summarizeDayFlow,
  SUPPORTED_CURRENCIES,
  type ActorContext,
  type CurrencyCode,
  type DayFlowEntry,
  type JournalEntry,
  type JournalLine,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { isTransitionAccount } from "./manualEntryChoices";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { EntryBadge, EntryDetailModel, StreamFilter, StreamModel, StreamRowModel } from "../ui/model/dailyModels";

export interface AiSuggestion {
  readonly description: string;
  readonly categoryId: string | null;
}

export function rateLabel(rateE6: number): string {
  const sign = rateE6 < 0 ? "-" : "";
  const abs = Math.abs(rateE6);
  const whole = Math.trunc(abs / 1_000_000);
  const frac = String(abs % 1_000_000).padStart(6, "0");
  return `${sign}${whole}.${frac}`;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function pricing(source: string | null): EntryDetailModel["pricing"] {
  if (!source?.startsWith('{"kind":"priced_settlement",')) return undefined;
  try {
    const item = JSON.parse(source) as Record<string, unknown>;
    const currency = SUPPORTED_CURRENCIES.find(value => value === item.originalCurrency);
    if (!currency || typeof item.originalMinor !== "number" || !Number.isSafeInteger(item.originalMinor) || item.originalMinor <= 0) return undefined;
    return {
      originalCurrency: currency, originalMinor: item.originalMinor, estimated: item.settlementKind === "estimated",
      referenceDate: typeof item.rateDate === "string" ? item.rateDate : null,
      referenceSource: typeof item.referenceSource === "string" ? item.referenceSource : null,
    };
  } catch {
    return undefined;
  }
}

function badgeOf(entry: JournalEntry): EntryBadge | null {
  if (entry.approvalStatus === "voided" || entry.entryKind === "void") {
    return "void";
  }
  if (entry.entryKind === "refund") {
    return "refund";
  }
  if (entry.source === "personal_advance") {
    return "advance";
  }
  return null;
}

function kindLabel(entry: JournalEntry): string {
  if (entry.entryKind === "transfer") {
    return "转账";
  }
  if (entry.entryKind === "lending") {
    return "借出";
  }
  if (entry.entryKind === "borrowing") {
    return "借入";
  }
  if (entry.entryKind === "refund") {
    return "退款";
  }
  if (entry.entryKind === "void") {
    return "冲销";
  }
  if (entry.categoryKind === "income") {
    return "收入";
  }
  if (entry.categoryKind === "expense") {
    return "支出";
  }
  return "其他";
}

function matches(entry: JournalEntry, filter: StreamFilter): boolean {
  if (filter === "expense") {
    return entry.categoryKind === "expense" && entry.entryKind === "standard";
  }
  if (filter === "income") {
    return entry.categoryKind === "income";
  }
  if (filter === "transfer") {
    return entry.entryKind === "transfer";
  }
  if (filter === "lending_refund") {
    return entry.entryKind === "lending" || entry.entryKind === "borrowing" || entry.entryKind === "refund";
  }
  return true;
}

function headline(lines: readonly JournalLine[]): JournalLine | null {
  return lines.find((line) => line.direction === "credit") ?? lines[0] ?? null;
}

function flowSign(entry: JournalEntry): StreamRowModel["flowSign"] {
  if (entry.entryKind === "refund" || entry.categoryKind === "income") {
    return "income";
  }
  if (entry.entryKind === "standard" && entry.categoryKind === "expense") {
    return "expense";
  }
  return "neutral";
}

export function searchLedger(
  store: AppLedger,
  actor: ActorContext,
  workspaceId: string,
  base: CurrencyCode,
  query: string,
  filter: StreamFilter,
  requestId: string,
): StreamModel | ScreenFailure {
  const entries = store.listEntries(actor, workspaceId);
  if (!entries.ok) {
    return fail(requestId, entries.error.message);
  }
  const accounts = store.listAccounts(actor, workspaceId);
  if (!accounts.ok) {
    return fail(requestId, accounts.error.message);
  }
  const byId = new Map(accounts.value.map((account) => [account.id, account]));
  const needle = query.trim().toLowerCase();
  const tagged: { row: StreamRowModel; flow: DayFlowEntry }[] = [];
  for (const entry of entries.value) {
    if (!matches(entry, filter)) {
      continue;
    }
    if (needle.length > 0 && !entry.description.toLowerCase().includes(needle)) {
      continue;
    }
    const lines = store.listEntryLines(actor, entry.id);
    if (!lines.ok) {
      return fail(requestId, lines.error.message);
    }
    const real = lines.value.find((item) => {
      const account = byId.get(item.accountId);
      return account !== undefined && !(isTransitionAccount(account.name) && !account.includeInNetWorth);
    });
    const price = pricing(entry.source);
    const line = price ? headline(lines.value) : real ?? headline(lines.value);
    if (line === null) {
      continue;
    }
    const account = byId.get(line.accountId);
    const profile = store.readAccountProfile(actor, line.accountId);
    tagged.push({
      row: {
        entryId: entry.id,
        date: entry.txDate,
        description: entry.description,
        kindLabel: kindLabel(entry),
        badge: badgeOf(entry),
        amountMinor: line.amountMinor,
        currency: line.currency,
        baseMinor: line.baseAmountMinor,
        baseCurrency: base,
        rateE6: line.exchangeRateE6,
        rateLabel: rateLabel(line.exchangeRateE6),
        flowSign: flowSign(entry),
        accountName: account?.name ?? "",
        bankPresetCode: profile.ok ? profile.value.bankPresetCode : null,
        crossCurrency: line.currency !== base,
        pricing: price,
      },
      flow: {
        txDate: entry.txDate,
        approvalStatus: entry.approvalStatus,
        entryKind: entry.entryKind,
        categoryKind: entry.categoryKind,
        source: entry.source,
        debitBaseMinor: entryDebitBase(lines.value),
      },
    });
  }
  tagged.sort((left, right) => (left.row.date < right.row.date ? 1 : left.row.date > right.row.date ? -1 : left.row.entryId < right.row.entryId ? 1 : -1));
  const days: StreamModel["days"][number][] = [];
  let flows: DayFlowEntry[] = [];
  for (const item of tagged) {
    const last = days[days.length - 1];
    if (last && last.date === item.row.date) {
      flows = [...flows, item.flow];
      days[days.length - 1] = { date: last.date, rows: [...last.rows, item.row], ...summarizeDayFlow(flows, last.date) };
    } else {
      flows = [item.flow];
      days.push({ date: item.row.date, rows: [item.row], ...summarizeDayFlow(flows, item.row.date) });
    }
  }
  return { ok: true, days };
}

export function readEntryDetail(
  store: AppLedger,
  actor: ActorContext,
  workspaceId: string,
  entryId: string,
  suggestion: AiSuggestion | null,
  requestId: string,
): EntryDetailModel | ScreenFailure {
  const entries = store.listEntries(actor, workspaceId);
  if (!entries.ok) {
    return fail(requestId, entries.error.message);
  }
  const entry = entries.value.find((item) => item.id === entryId);
  if (entry === undefined) {
    return fail(requestId, "找不到这笔记账。");
  }
  const lines = store.listEntryLines(actor, entry.id);
  if (!lines.ok) {
    return fail(requestId, lines.error.message);
  }
  const accounts = store.listAccounts(actor, workspaceId);
  if (!accounts.ok) {
    return fail(requestId, accounts.error.message);
  }
  const names = new Map(accounts.value.map((account) => [account.id, account.name]));
  const line = headline(lines.value);
  if (line === null) {
    return fail(requestId, "这笔记账没有分录行。");
  }
  return {
    ok: true,
    canRefund: entry.entryKind === "standard" && entry.categoryKind === "expense" && entry.approvalStatus === "posted" && entry.lockedAt === null,
    ...(entry.entryKind === "standard" && entry.source === ASSISTANT_PERSONAL_SOURCE ? { canCorrectAssistantAmount: true as const } : {}),
    entryId: entry.id,
    description: entry.description,
    categoryId: entry.categoryId,
    txDate: entry.txDate,
    accrualPeriod: entry.accrualPeriod,
    locked: entry.lockedAt !== null,
    voided: entry.approvalStatus === "voided",
    amountMinor: line.amountMinor,
    currency: line.currency,
    rateE6: line.exchangeRateE6,
    rateLabel: rateLabel(line.exchangeRateE6),
    suggestion,
    pricing: pricing(entry.source),
    lines: lines.value.map((item) => ({
      accountName: names.get(item.accountId) ?? item.accountId,
      direction: item.direction,
      amountMinor: item.amountMinor,
      currency: item.currency,
      rateE6: item.exchangeRateE6,
      rateLabel: rateLabel(item.exchangeRateE6),
      baseMinor: item.baseAmountMinor,
    })),
  };
}
