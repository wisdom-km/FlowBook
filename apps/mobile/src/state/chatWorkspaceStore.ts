import type { WorkspaceType } from "@flowbook/core";
import { createStore, type StoreApi } from "zustand/vanilla";

export interface CalendarFilter {
  readonly year: number;
  readonly month: number;
  readonly filter: string;
}

export interface PendingDraftCard {
  readonly id?: string;
  readonly title: string;
  readonly amountMinor: number | null;
  readonly workspaceType: WorkspaceType | null;
}

export interface BookChatState {
  readonly draftText: string;
  readonly pendingCards: readonly PendingDraftCard[];
  readonly calendar: CalendarFilter;
}

export interface ChatWorkspaceState {
  readonly books: Readonly<Record<string, BookChatState>>;
  readonly programmaticScrolling: boolean;
  readonly userDragging: boolean;
  readonly dismissKeyboard: boolean;
  book(workspaceId: string): BookChatState;
  setDraft(workspaceId: string, draftText: string): void;
  setPendingCards(workspaceId: string, pendingCards: readonly PendingDraftCard[]): void;
  setCalendar(workspaceId: string, calendar: CalendarFilter): void;
  beginProgrammaticScroll(): void;
  endProgrammaticScroll(): void;
  beginUserDrag(): void;
  endUserDrag(): void;
  noteScroll(): void;
  clearDismissKeyboard(): void;
}

// Month zero follows the workspace clock until the user navigates.
const EMPTY_CALENDAR: CalendarFilter = { year: 0, month: 0, filter: "all" };

function emptyBook(): BookChatState {
  return { draftText: "", pendingCards: [], calendar: EMPTY_CALENDAR };
}

function withBook(
  books: Readonly<Record<string, BookChatState>>,
  workspaceId: string,
  patch: Partial<BookChatState>,
): Record<string, BookChatState> {
  const current = books[workspaceId] ?? emptyBook();
  return { ...books, [workspaceId]: { ...current, ...patch } };
}

export function createChatWorkspaceStore(): StoreApi<ChatWorkspaceState> {
  return createStore<ChatWorkspaceState>()((set, get) => ({
    books: {},
    programmaticScrolling: false,
    userDragging: false,
    dismissKeyboard: false,
    book(workspaceId: string): BookChatState {
      return get().books[workspaceId] ?? emptyBook();
    },
    setDraft(workspaceId: string, draftText: string): void {
      set({ books: withBook(get().books, workspaceId, { draftText }) });
    },
    setPendingCards(workspaceId: string, pendingCards: readonly PendingDraftCard[]): void {
      set({ books: withBook(get().books, workspaceId, { pendingCards }) });
    },
    setCalendar(workspaceId: string, calendar: CalendarFilter): void {
      set({ books: withBook(get().books, workspaceId, { calendar }) });
    },
    beginProgrammaticScroll(): void {
      set({ programmaticScrolling: true, dismissKeyboard: false });
    },
    endProgrammaticScroll(): void {
      set({ programmaticScrolling: false });
    },
    beginUserDrag(): void {
      set({ userDragging: true, dismissKeyboard: false });
    },
    endUserDrag(): void {
      set({ userDragging: false });
    },
    noteScroll(): void {
      const state = get();
      if (state.programmaticScrolling || !state.userDragging) {
        return;
      }
      set({ dismissKeyboard: true });
    },
    clearDismissKeyboard(): void {
      set({ dismissKeyboard: false });
    },
  }));
}

export const chatWorkspaceStore = createChatWorkspaceStore();
