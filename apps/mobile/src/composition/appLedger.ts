import type {
  ActorContext,
  Account,
  CurrencyCode,
  DomainError,
  GroupKind,
  LedgerStore,
  RecurringRule,
  Result,
  Workspace,
  WorkspaceType,
} from "@flowbook/core";
import type { AccountDraft, FxRateRecord, MerchantOverride, NewWorkspace } from "../adapters/sqlite/sqliteCatalog";

export interface AccountProfile {
  readonly id: string;
  readonly name: string;
  readonly groupKind: GroupKind;
  readonly currency: CurrencyCode;
  readonly includeInNetWorth: boolean;
  readonly bankPresetCode: string | null;
  readonly cardLast4: string | null;
  readonly creditLimitMinor?: number | null;
  readonly dueDay: number | null;
  readonly archivedAt: string | null;
}

export interface AppLedger extends LedgerStore {
  listWorkspaces(actor: ActorContext): Result<readonly Workspace[], DomainError>;
  saveRecurringRule(actor: ActorContext, rule: RecurringRule): Result<RecurringRule, DomainError>;
  listRecurringRules(actor: ActorContext, workspaceId: string): Result<readonly RecurringRule[], DomainError>;
  readAccountProfiles?(actor: ActorContext, workspaceId: string): Result<readonly AccountProfile[], DomainError>;
  readAccountProfile(actor: ActorContext, accountId: string): Result<AccountProfile, DomainError>;
  listAttachmentEntryIds(actor: ActorContext, workspaceId: string): Result<readonly string[], DomainError>;
  listCategories(actor: ActorContext, workspaceId: string): Result<readonly { readonly id: string; readonly name: string; readonly kind: "expense" | "income" }[], DomainError>;
  createWorkspace(actor: ActorContext, input: NewWorkspace): Result<Workspace, DomainError>;
  createAccount(actor: ActorContext, input: AccountDraft): Result<Account, DomainError>;
  listMerchantOverrides(actor: ActorContext, workspaceId: string): Result<readonly MerchantOverride[], DomainError>;
  findFxRate(
    actor: ActorContext,
    workspaceId: string,
    baseCurrency: string,
    quoteCurrency: string,
    rateDate: string,
  ): Result<FxRateRecord | null, DomainError>;
  findLatestFxRate(
    actor: ActorContext,
    workspaceId: string,
    baseCurrency: string,
    quoteCurrency: string,
  ): Result<FxRateRecord | null, DomainError>;
  close?(): void;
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
