import type { FinanceReadView, PostingReceipt } from "./financeReadView";
import type { FinancialReminderAction } from "./dailyModels";
import type { PersonalCalendarKind } from "./personalCalendar";
import {
  addMinor,
  daysInMonth,
  foldDraftCards,
  parseReplyBlocks,
  type AssetLayers,
  type CurrencyCode,
  type FormatBlock,
  type GroupKind,
  type CnyPerUnitE6,
  type MonthBoard,
  type WorkspaceType,
} from "@flowbook/core";
import { isTransitionAccount } from "../../composition/manualEntryChoices";
import { currencyTotalsOf, fxNoteFor, type CurrencyTotal } from "./assetView";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { moneyLabel, radius } from "../tokens/tokens";

export interface ScreenFailure {
  readonly ok: false;
  readonly requestId: string;
  readonly message: string;
}

export interface CalendarFilterChoice {
  readonly id: string;
  readonly label: string;
  readonly selected: boolean;
}

interface CalendarRowModel {
  readonly title: string;
  readonly amountLabel: string | null;
  readonly category?: PersonalCalendarKind;
  readonly overdue?: boolean;
  readonly dueSoon?: boolean;
}

export interface CalendarCellModel {
  readonly categories?: readonly PersonalCalendarKind[];
  readonly date: string;
  readonly day: number;
  readonly inMonth: boolean;
  readonly isToday: boolean;
  readonly marked: boolean;
  readonly tone: "danger" | "warning" | "info" | null;
  readonly cornerRadius: typeof radius.calendarDay;
  readonly items: readonly CalendarRowModel[];
}

export interface CalendarScreenModel {
  readonly ok: true;
  readonly filters: readonly CalendarFilterChoice[];
  readonly year: number;
  readonly month: number;
  readonly selectedDate: string;
  readonly cells: readonly CalendarCellModel[];
  readonly dayTitle: string;
  readonly dayItems: readonly CalendarRowModel[];
  readonly dayEmpty: string | null;
}

export interface AssetAccountModel {
  readonly id: string;
  readonly name: string;
  readonly groupKind: GroupKind;
  readonly currency: CurrencyCode;
  readonly included: boolean;
  readonly bankPresetCode: string | null;
  readonly cardLast4: string | null;
  readonly tail: string;
  readonly amountMinor: number;
  readonly amountLabel: string;
  readonly baseEquivalentMinor: number;
}

export interface AssetGroupModel {
  readonly kind: GroupKind;
  readonly title: string;
  readonly totalMinor: number;
  readonly totalLabel: string;
  readonly accounts: readonly AssetAccountModel[];
}

export interface AssetsScreenModel {
  readonly ok: true;
  readonly phase: "ready" | "empty";
  readonly hidden: boolean;
  readonly currency: CurrencyCode;
  readonly netWorthMinor: number;
  readonly netWorthLabel: string;
  readonly assetMinor: number;
  readonly assetLabel: string;
  readonly liabilityMinor: number;
  readonly liabilityLabel: string;
  readonly lentMinor: number;
  readonly lentLabel: string;
  readonly borrowedMinor: number;
  readonly borrowedLabel: string;
  readonly liquidMinor: number;
  readonly valuationMinor: number;
  readonly receivableMinor: number;
  readonly groups: readonly AssetGroupModel[];
  readonly labels: readonly string[];
  readonly currencyTotals: readonly CurrencyTotal[];
  readonly fxNote: string;
}

export interface ChatCardModel {
  readonly id: string;
  readonly title: string;
  readonly amountLabel: string;
  readonly simulation?: "pending" | "confirmed" | "cancelled" | "expired";
  readonly postingEntryId?: string;
  readonly toolKind?: "account" | "reminder" | "posting";
  readonly toolResult?: string;
  readonly reminderCandidate?: string;
  readonly reminderAction?: "cancel" | "copy" | "reschedule" | "create" | "snooze" | "undo";
}

export interface ChatMessageModel {
  readonly postingReceipt?: PostingReceipt;
  readonly financeRead?: FinanceReadView;
  readonly financialReminder?: FinancialReminderAction;
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly blocks: readonly FormatBlock[];
  readonly alert: string | null;
  readonly thinking: string | null;
  readonly thoughtSeconds: number;
  readonly cards: readonly ChatCardModel[];
  readonly hiddenCount: number;
  readonly degraded: boolean;
}

export const OFFLINE_AI_MESSAGE =
  "还没有配置对话模型。这次没有调用模型，也没有改动账本。请用「手动记一笔」先把账记上。";

export function calendarFilters(type: WorkspaceType, selected: string): readonly CalendarFilterChoice[] {
  const source =
    type === "personal"
      ? [
          ["all", "全部"],
          ["subscription", "仅看订阅"],
          ["debt_and_card", "仅看还款/借贷"],
        ]
      : [
          ["all", "全部"],
          ["subscription_and_fixed", "订阅与固定"],
          ["ar_ap", "应收应付"],
        ];
  return source.map(([id, label]) => ({
    id: id ?? "all",
    label: label ?? "",
    selected: id === selected,
  }));
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function isoShift(iso: string, days: number): string {
  const [year, month, day] = iso.split("-");
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function mondayOffset(iso: string): number {
  const [year, month, day] = iso.split("-");
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const weekday = date.getUTCDay();
  return weekday === 0 ? 6 : weekday - 1;
}

export function buildCalendarModel(input: {
  readonly board: MonthBoard;
  readonly type: WorkspaceType;
  readonly filter: string;
  readonly today: string;
  readonly selectedDate: string;
  readonly hidden: boolean;
  readonly currency: CurrencyCode;
}): CalendarScreenModel {
  const prefix = `${input.board.year}-${pad(input.board.month)}`;
  const first = `${prefix}-01`;
  const start = isoShift(first, -mondayOffset(first));
  const span = Math.ceil((mondayOffset(first) + daysInMonth(input.board.year, input.board.month)) / 7) * 7;
  const cells: CalendarCellModel[] = [];
  for (let offset = 0; offset < span; offset += 1) {
    const date = isoShift(start, offset);
    const dayCell = input.board.cells[date];
    const marked = dayCell !== undefined && dayCell.items.length > 0;
    const tone = marked && dayCell !== undefined ? dayCell.tone : null;
    const items = (dayCell?.items ?? []).map((item): CalendarRowModel => ({
      ...(input.type === "personal" ? {
        category: item.family === "subscription" ? "subscription" : item.kind === "card_due" ? "repayment" :
          item.kind === "debt" ? "loan" : "other",
        overdue: item.tone === "danger",
        dueSoon: item.tone === "warning",
      } : {}),
      title: item.title,
      amountLabel:
        item.amountMinor === null || item.currency === null
          ? null
          : formatDisplayMoney(item.amountMinor, item.currency, input.hidden),
    }));
    cells.push({
      date,
      day: Number(date.slice(8)),
      inMonth: date.startsWith(prefix),
      isToday: date === input.today,
      marked,
      tone,
      cornerRadius: radius.calendarDay,
      items,
    });
  }
  const selected = cells.find((cell) => cell.date === input.selectedDate) ?? cells.find((cell) => cell.inMonth);
  const dayItems = selected?.items ?? [];
  return {
    ok: true,
    filters: calendarFilters(input.type, input.filter),
    year: input.board.year,
    month: input.board.month,
    selectedDate: selected?.date ?? first,
    cells,
    dayTitle: selected?.date ?? first,
    dayItems,
    dayEmpty: dayItems.length === 0 ? "这一天没有待办" : null,
  };
}

const GROUP_TITLES: readonly { readonly kind: GroupKind; readonly title: string }[] = [
  { kind: "liquid", title: "流动资金" },
  { kind: "valuation", title: "估值/定期资产" },
  { kind: "receivable", title: "借出" },
  { kind: "liability", title: "负债" },
];

export interface AssetProfile {
  readonly id: string;
  readonly name: string;
  readonly groupKind: GroupKind;
  readonly currency: CurrencyCode;
  readonly included: boolean;
  readonly bankPresetCode: string | null;
  readonly cardLast4: string | null;
  readonly amountMinor: number;
  readonly baseEquivalentMinor: number;
}

function layerMinor(kind: GroupKind, layers: AssetLayers): number {
  if (kind === "liquid") {
    return layers.liquidMinor;
  }
  if (kind === "valuation") {
    return layers.valuationMinor;
  }
  if (kind === "receivable") {
    return layers.receivableMinor;
  }
  return layers.liabilityMinor;
}

export function buildAssetsModel(input: {
  readonly layers: AssetLayers;
  readonly profiles: readonly AssetProfile[];
  readonly currency: CurrencyCode;
  readonly hidden: boolean;
  readonly rateTable: CnyPerUnitE6 | null;
  readonly offlineFx: boolean;
}): AssetsScreenModel {
  const assetMinor = addMinor(addMinor(input.layers.liquidMinor, input.layers.valuationMinor), input.layers.receivableMinor);
  const paint = (amount: number) => moneyLabel(amount, input.currency, input.hidden);
  const visible = input.profiles.filter((profile) => !(isTransitionAccount(profile.name) && !profile.included));
  const accounts = visible.map((profile) => ({
    id: profile.id,
    name: profile.name,
    groupKind: profile.groupKind,
    currency: profile.currency,
    included: profile.included,
    bankPresetCode: profile.bankPresetCode,
    cardLast4: profile.cardLast4 === null || profile.cardLast4.length === 0 ? null : profile.cardLast4,
    tail: profile.cardLast4 === null || profile.cardLast4.length === 0 ? profile.currency : `尾号 ${profile.cardLast4} · ${profile.currency}`,
    amountMinor: profile.amountMinor,
    amountLabel: moneyLabel(profile.amountMinor, profile.currency, input.hidden),
    baseEquivalentMinor: profile.baseEquivalentMinor,
  }));
  const groups = GROUP_TITLES.map((group) => {
    const rows = accounts.filter((account) => account.groupKind === group.kind);
    return {
      kind: group.kind,
      title: group.title,
      totalMinor: layerMinor(group.kind, input.layers),
      totalLabel: paint(layerMinor(group.kind, input.layers)),
      accounts: rows,
    };
  });
  const labels = [
    paint(input.layers.netWorthMinor),
    paint(assetMinor),
    paint(input.layers.liabilityMinor),
    paint(input.layers.receivableMinor),
    paint(input.layers.liabilityMinor),
    ...accounts.map((account) => account.amountLabel),
    ...groups.map((group) => group.totalLabel),
  ];
  return {
    ok: true,
    phase: accounts.length === 0 ? "empty" : "ready",
    hidden: input.hidden,
    currency: input.currency,
    netWorthMinor: input.layers.netWorthMinor,
    netWorthLabel: paint(input.layers.netWorthMinor),
    assetMinor,
    assetLabel: paint(assetMinor),
    liabilityMinor: input.layers.liabilityMinor,
    liabilityLabel: paint(input.layers.liabilityMinor),
    lentMinor: input.layers.receivableMinor,
    lentLabel: paint(input.layers.receivableMinor),
    borrowedMinor: input.layers.liabilityMinor,
    borrowedLabel: paint(input.layers.liabilityMinor),
    liquidMinor: input.layers.liquidMinor,
    valuationMinor: input.layers.valuationMinor,
    receivableMinor: input.layers.receivableMinor,
    groups,
    labels,
    currencyTotals: currencyTotalsOf(
      input.profiles.map((profile) => ({
        currency: profile.currency,
        nativeMinor: profile.amountMinor,
        baseEquivalentMinor: profile.baseEquivalentMinor,
        included: profile.included,
        groupKind: profile.groupKind,
      })),
      input.currency,
    ),
    fxNote: fxNoteFor(
      input.profiles.filter((profile) => profile.included).map((profile) => profile.currency),
      input.currency,
      input.rateTable,
      input.offlineFx,
    ),
  };
}

export function replyOf(text: string): readonly FormatBlock[] {
  return parseReplyBlocks(text);
}

export function foldedCards<T extends { readonly id: string; readonly title: string; readonly amountLabel: string }>(
  cards: readonly T[],
  expanded: boolean,
): { readonly visible: readonly T[]; readonly hiddenCount: number } {
  if (expanded) {
    return { visible: cards, hiddenCount: 0 };
  }
  const folded = foldDraftCards(cards);
  return { visible: folded.visible, hiddenCount: folded.hiddenCount };
}

export function chatMessage(input: {
  readonly postingReceipt?: PostingReceipt;
  readonly financeRead?: FinanceReadView;
  readonly id: string;
  readonly financialReminder?: FinancialReminderAction;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly alert: string | null;
  readonly thinking: string | null;
  readonly thoughtSeconds: number;
  readonly cards: readonly ChatCardModel[];
  readonly degraded: boolean;
}): ChatMessageModel {
  const folded = foldedCards(input.cards, false);
  return {
    id: input.id,
    ...(input.postingReceipt ? { postingReceipt: input.postingReceipt } : {}),
    ...(input.financeRead ? { financeRead: input.financeRead } : {}),
    ...(input.financialReminder ? { financialReminder: input.financialReminder } : {}),
    role: input.role,
    text: input.text,
    blocks: input.role === "assistant" ? parseReplyBlocks(input.text) : [],
    alert: input.alert,
    thinking: input.thinking,
    thoughtSeconds: input.thoughtSeconds,
    cards: input.cards,
    hiddenCount: folded.hiddenCount,
    degraded: input.degraded,
  };
}
