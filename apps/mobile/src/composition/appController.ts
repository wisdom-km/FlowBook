import { buildMonthBoard, type StreamDelta, type Workspace, type WorkspaceType } from "@flowbook/core";
import type { PendingCard } from "./appLedger";
import { readAssets, type AssetRefresh } from "./assetRead";
import { type AppControllerDeps } from "./appControllerTypes";
import { createChatSelection } from "./chatHistory";
import { removeThreadCard, presentTurn, sendAssistantMessage, storedTurns, type StoredTurn } from "./chatThread";
import { calendarQuery, companyFilter, dueCount, personalFilter, shiftMonth, todayOf, totalsMatch } from "./controllerSupport";
import { bindDaily } from "./dailyBooks";
import { bindReceiptScan } from "./receiptScanOps";
import { wireUtility } from "./wireUtility";
import {
  confirmInvoice,
  notPosted,
  postManual,
  type InvoiceConfirmInput,
  type ManualPostInput,
  type PostOutcome,
} from "./invoicePost";
import {
  buildCalendarModel,
  type AssetsScreenModel,
  type CalendarScreenModel,
  type ChatMessageModel,
  type ScreenFailure,
} from "../ui/model/core5Models";
export type { AppControllerDeps, InvoiceConfirmInput, ManualPostInput, PostOutcome };
export interface SwitchPreview {
  readonly ok: true;
  readonly currentName: string;
  readonly currentKind: WorkspaceType;
  readonly targetId: string;
  readonly targetName: string;
  readonly targetKind: WorkspaceType;
  readonly note: string;
}
export interface HomeStrip {
  readonly reviewCount: number;
  readonly confirmCount: number;
  readonly dueCount: number;
}
export interface AccountChoice {
  readonly id: string;
  readonly name: string;
  readonly includeInNetWorth: boolean;
  readonly groupKind: string;
  readonly currency: Workspace["baseCurrency"];
  readonly bankPresetCode: string | null;
}
function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}
export function createAppController(deps: AppControllerDeps) {
  const threads = new Map<string, StoredTurn[]>();
  const suggestions = new Map<string, InvoiceConfirmInput>();
  const selected = new Map<string, string>();
  const chats = createChatSelection();
  let currentId: string | null = null;
  let pendingSwitchId: string | null = null;
  let hidden = false;
  const confirmedCards = new Set<string>();
  function workspaces(): readonly Workspace[] {
    const listed = deps.store.listWorkspaces(deps.actor);
    return listed.ok ? listed.value.filter((item) => item.archivedAt === null) : [];
  }
  function current(): Workspace | null {
    return workspaces().find((item) => item.id === currentId) ?? null;
  }
  function bookCalendar(workspaceId: string) {
    return deps.chat.getState().book(workspaceId).calendar;
  }
  function boot(): void {
    const personal = workspaces().find((item) => item.type === "personal");
    currentId = personal?.id ?? workspaces()[0]?.id ?? null;
  }
  boot();
  const scans = bindReceiptScan({ deps, threads, suggestions, current, chats });
  const daily = bindDaily(deps, current, workspaces);
  function confirmCard(input: InvoiceConfirmInput): PostOutcome {
    const workspace = current();
    const id = deps.requestId();
    if (workspace === null) {
      return notPosted(id, "not_found", "还没有账本。");
    }
    const cardId = input.cardId;
    if (cardId !== undefined && cardId.length > 0 && confirmedCards.has(cardId)) {
      return notPosted(id, "already_confirmed", "这张确认卡已经入账，不能再记一次。");
    }
    const source = cardId ? suggestions.get(cardId) : undefined;
    if (source?.workspaceId && source.workspaceId !== workspace.id) {
      deps.logger.warn("scan_rejected", id, "mobile.receipt", { reason_code: "workspace_mismatch" });
      return notPosted(id, "workspace_mismatch", "草稿已转交或属于另一账本。");
    }
    const pending = cardId && deps.chat.getState().book(workspace.id).pendingCards.some(card => card.id === cardId);
    if ((cardId !== undefined && (!source || !pending)) || (!source && (input.currency || input.pdfSource || input.imageUri))) {
      return notPosted(id, "expired", "草稿已失效，请重新识别。");
    }
    const posted = confirmInvoice(
      { store: deps.store, actor: deps.actor, logger: deps.logger, requestId: id, nowIso: deps.now(), entryId: deps.entryId, noteEntry: daily.remember },
      workspace,
      workspaces(),
      source?.currency ? { ...input, currency: source.currency, direction: source.direction } : input,
    );
    if (posted.posted && cardId !== undefined && cardId.length > 0) {
      confirmedCards.add(cardId);
      forgetCard(workspace.id, cardId);
    }
    return posted;
  }
  const utility = wireUtility({
    deps,
    current,
    workspaces,
    setCurrent: (id) => {
      scans.cancelReceiptScan();
      currentId = id;
    },
    suggestions,
    confirmed: confirmedCards,
    forgetCard,
    confirmCard,
    setPrivacy: (value) => { hidden = value; },
    replaceThread: (workspaceId, turns) => {
      threads.set(workspaceId, storedTurns(turns, deps.entryId));
    },
    chats,
  });

  function forgetCard(workspaceId: string, cardId: string): void {
    suggestions.delete(cardId);
    const pending = deps.chat.getState().book(workspaceId).pendingCards;
    deps.chat.getState().setPendingCards(
      workspaceId,
      pending.filter((card) => card.id !== cardId),
    );
    const thread = threads.get(workspaceId) ?? [];
    threads.set(
      workspaceId,
      removeThreadCard(thread, cardId),
    );
  }
  return {
    aiAvailable(): boolean { return deps.gateway !== null; },
    currentWorkspace(): { id: string; type: WorkspaceType; name: string; baseCurrency: Workspace["baseCurrency"] } | null {
      const workspace = current();
      if (workspace === null) {
        return null;
      }
      return { id: workspace.id, type: workspace.type, name: workspace.name, baseCurrency: workspace.baseCurrency };
    },
    otherWorkspaces(): readonly { id: string; type: WorkspaceType; name: string }[] {
      return workspaces()
        .filter((item) => item.id !== currentId)
        .map((item) => ({ id: item.id, type: item.type, name: item.name }));
    },
    requestSwitch(targetId: string): SwitchPreview | ScreenFailure {
      const workspace = current();
      const target = workspaces().find((item) => item.id === targetId);
      const id = deps.requestId();
      if (workspace === null || target === undefined) {
        return fail(id, "找不到要切换的账本。");
      }
      if (target.id === workspace.id) {
        return fail(id, "当前已经是这个账本。");
      }
      pendingSwitchId = target.id;
      return {
        ok: true,
        currentName: workspace.name,
        currentKind: workspace.type,
        targetId: target.id,
        targetName: target.name,
        targetKind: target.type,
        note: "草稿与筛选按账本独立保存。",
      };
    },
    confirmSwitch(): { ok: true } | ScreenFailure {
      const id = deps.requestId();
      if (pendingSwitchId === null) {
        return fail(id, "请先点明确认，再切换账本。");
      }
      scans.cancelReceiptScan();
      currentId = pendingSwitchId;
      pendingSwitchId = null;
      return { ok: true };
    },
    cancelSwitch(): void { pendingSwitchId = null; },
    draft(): string {
      return currentId === null ? "" : deps.chat.getState().book(currentId).draftText;
    },
    setDraft(text: string): void {
      if (currentId !== null) {
        deps.chat.getState().setDraft(currentId, text);
      }
    },
    replacePending(cards: readonly PendingCard[]): void {
      if (currentId !== null) {
        deps.chat.getState().setPendingCards(currentId, cards);
      }
    },
    pendingCount(): number {
      return currentId === null ? 0 : deps.chat.getState().book(currentId).pendingCards.length;
    },
    calendarFilter(): string {
      return currentId === null ? "all" : bookCalendar(currentId).filter;
    },
    setCalendarFilter(filter: string): boolean {
      const workspace = current();
      if (workspace === null) {
        return false;
      }
      const next = workspace.type === "personal" ? personalFilter(filter) : companyFilter(filter);
      if (next !== filter && filter !== "all") {
        return false;
      }
      const calendar = bookCalendar(workspace.id);
      deps.chat.getState().setCalendar(workspace.id, { ...calendar, filter: next });
      return true;
    },
    setMonth(year: number, month: number): void {
      if (currentId === null) {
        return;
      }
      const calendar = bookCalendar(currentId);
      deps.chat.getState().setCalendar(currentId, { ...calendar, year, month });
    },
    shiftMonth(delta: number): void {
      if (currentId === null) {
        return;
      }
      const calendar = bookCalendar(currentId);
      const next = shiftMonth(calendar.year, calendar.month, delta);
      deps.chat.getState().setCalendar(currentId, { ...calendar, ...next });
    },
    selectDate(date: string): void {
      if (currentId !== null) {
        selected.set(currentId, date);
      }
    },
    jumpToday(): void {
      if (currentId === null) {
        return;
      }
      const today = todayOf(deps.now());
      const calendar = bookCalendar(currentId);
      deps.chat.getState().setCalendar(currentId, { ...calendar, year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
      selected.set(currentId, today);
    },
    privacyHidden(): boolean { return hidden; },
    setPrivacyHidden(value: boolean): void { hidden = value; },
    beginProgrammaticScroll(): void {
      deps.chat.getState().beginProgrammaticScroll();
    },
    endProgrammaticScroll(): void {
      deps.chat.getState().endProgrammaticScroll();
    },
    beginUserDrag(): void {
      deps.chat.getState().beginUserDrag();
    },
    endUserDrag(): void {
      deps.chat.getState().endUserDrag();
    },
    noteScroll(): void {
      deps.chat.getState().noteScroll();
    },
    dismissKeyboard(): boolean {
      return deps.chat.getState().dismissKeyboard;
    },
    clearDismissKeyboard(): void {
      deps.chat.getState().clearDismissKeyboard();
    },
    homeStrip(): HomeStrip {
      const workspace = current();
      if (workspace === null) {
        return { reviewCount: 0, confirmCount: 0, dueCount: 0 };
      }
      const entries = deps.store.listEntries(deps.actor, workspace.id);
      const reviewCount = entries.ok ? entries.value.filter((entry) => entry.approvalStatus === "pending").length : 0;
      const confirmCount = deps.chat.getState().book(workspace.id).pendingCards.length;
      const query = calendarQuery(deps.store, deps.actor, workspace, bookCalendar(workspace.id), todayOf(deps.now()));
      const due = query.ok ? dueCount(query.value) : null;
      return { reviewCount, confirmCount, dueCount: due !== null && due.ok ? due.value : 0 };
    },
    messages(): readonly ChatMessageModel[] {
      const workspace = current();
      if (workspace === null) {
        return [];
      }
      return (threads.get(workspace.id) ?? []).map((turn) => presentTurn(turn, hidden, workspace.baseCurrency));
    },
    suggestion(cardId: string): InvoiceConfirmInput | null {
      return suggestions.get(cardId) ?? null;
    },
    accountChoices(): readonly AccountChoice[] {
      const workspace = current();
      if (workspace === null) {
        return [];
      }
      const listed = deps.store.listAccounts(deps.actor, workspace.id);
      if (!listed.ok) {
        return [];
      }
      return listed.value
        .filter((account) => account.archivedAt === null)
        .map((account) => {
          const profile = deps.store.readAccountProfile(deps.actor, account.id);
          return {
            id: account.id,
            name: account.name,
            includeInNetWorth: account.includeInNetWorth,
            groupKind: account.groupKind,
            currency: account.currency,
            bankPresetCode: profile.ok ? profile.value.bankPresetCode : null,
          };
        });
    },
    calendar(): CalendarScreenModel | ScreenFailure {
      const workspace = current();
      const id = deps.requestId();
      if (workspace === null) {
        return fail(id, "还没有账本。");
      }
      const calendar = bookCalendar(workspace.id);
      const today = todayOf(deps.now());
      const query = calendarQuery(deps.store, deps.actor, workspace, calendar, today);
      if (!query.ok) {
        return fail(id, query.error.message);
      }
      const board = buildMonthBoard(query.value);
      if (!board.ok) {
        return fail(id, board.error.message);
      }
      return buildCalendarModel({
        board: board.value,
        type: workspace.type,
        filter: calendar.filter,
        today,
        selectedDate: selected.get(workspace.id) ?? today,
        hidden,
        currency: workspace.baseCurrency,
      });
    },
    assets(refresh?: AssetRefresh): Promise<AssetsScreenModel | ScreenFailure> {
      const workspace = current();
      if (workspace === null) {
        return Promise.resolve(fail(deps.requestId(), "还没有账本。"));
      }
      const originalHidden = hidden;
      return readAssets(deps, workspace, originalHidden, refresh && {
        isCurrent: () => current()?.id === workspace.id && hidden === originalHidden && refresh.isCurrent(),
        publish: refresh.publish,
      });
    },
    postManual(input: ManualPostInput): PostOutcome {
      const workspace = current();
      const id = deps.requestId();
      if (workspace === null) {
        return notPosted(id, "not_found", "还没有账本。");
      }
      return postManual(
        { store: deps.store, actor: deps.actor, logger: deps.logger, requestId: id, nowIso: deps.now(), entryId: deps.entryId, noteEntry: daily.remember },
        workspace,
        input,
      );
    },
    previewInvoice(input: InvoiceConfirmInput): { match: boolean; message: string } {
      const matched = totalsMatch(input.netMinor, input.taxMinor, input.grossMinor, input.amountMinor);
      if (!matched.ok) {
        return { match: false, message: matched.error.message };
      }
      return { match: true, message: "税额反算一致" };
    },
    confirmInvoice: confirmCard,
    selectedChatId(): string | null {
      const workspace = current();
      return workspace === null ? null : chats.get(workspace.id);
    },
    sendMessage(text: string, onDelta?: (delta: StreamDelta) => void): Promise<ChatMessageModel | ScreenFailure> {
      const workspace = current();
      if (workspace === null) {
        return Promise.resolve(fail(deps.requestId(), "还没有账本。"));
      }
      return sendAssistantMessage({
        deps,
        workspace,
        threads,
        suggestions,
        calendar: bookCalendar(workspace.id),
        hidden,
        text,
        selection: chats,
        onDelta,
      });
    },
    ...daily.api,
    ...utility,
    ...scans,
  };
}
export type AppController = ReturnType<typeof createAppController>;
