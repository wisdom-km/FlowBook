import type {
  ActorContext,
  CurrencyCode,
  DomainError,
  GroupKind,
  LedgerStore,
  RecurringRule,
  Result,
  Workspace,
  WorkspaceType,
} from "@flowbook/core";

export interface AccountProfile {
  readonly id: string;
  readonly name: string;
  readonly groupKind: GroupKind;
  readonly currency: CurrencyCode;
  readonly includeInNetWorth: boolean;
  readonly bankPresetCode: string | null;
  readonly cardLast4: string | null;
  readonly dueDay: number | null;
  readonly archivedAt: string | null;
}

export interface AppLedger extends LedgerStore {
  listWorkspaces(actor: ActorContext): Result<readonly Workspace[], DomainError>;
  listRecurringRules(actor: ActorContext, workspaceId: string): Result<readonly RecurringRule[], DomainError>;
  readAccountProfile(actor: ActorContext, accountId: string): Result<AccountProfile, DomainError>;
  listAttachmentEntryIds(actor: ActorContext, workspaceId: string): Result<readonly string[], DomainError>;
  listCategories(actor: ActorContext, workspaceId: string): Result<readonly { readonly id: string }[], DomainError>;
}

export interface PendingCard {
  readonly id?: string;
  readonly title: string;
  readonly amountMinor: number | null;
  readonly workspaceType: WorkspaceType | null;
}

export interface ChatSlice {
  readonly draftText: string;
  readonly pendingCards: readonly PendingCard[];
  readonly calendar: { readonly year: number; readonly month: number; readonly filter: string };
}

export interface ChatPort {
  getState(): {
    book(workspaceId: string): ChatSlice;
    setDraft(workspaceId: string, draftText: string): void;
    setPendingCards(workspaceId: string, cards: readonly PendingCard[]): void;
    setCalendar(workspaceId: string, calendar: ChatSlice["calendar"]): void;
    beginProgrammaticScroll(): void;
    endProgrammaticScroll(): void;
    beginUserDrag(): void;
    endUserDrag(): void;
    noteScroll(): void;
    clearDismissKeyboard(): void;
    readonly dismissKeyboard: boolean;
  };
}
