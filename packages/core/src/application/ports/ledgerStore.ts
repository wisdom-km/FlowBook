import type {
  Account,
  ActorContext,
  JournalEntry,
  JournalLine,
  PeriodLock,
  SettlementLink,
  Workspace,
} from "../../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";

export function authorizeWorkspace(
  actor: ActorContext,
  workspace: Workspace | undefined,
  requestedId: string,
): Result<Workspace, DomainError> {
  if (!actor.authorizedWorkspaceIds.includes(requestedId)) {
    return err(domainError(REASON.workspaceForbidden, "当前身份无权读取该工作区。见 ARCHITECTURE.md 第 8 节。"));
  }
  if (!workspace || workspace.id !== requestedId) {
    return err(domainError(REASON.notFound, "工作区不存在。"));
  }
  if (actor.role === "accountant" && workspace.type === "personal") {
    return err(
      domainError(
        REASON.accountantPersonalForbidden,
        "会计角色严禁读取个人工作区。见 ARCHITECTURE.md 第 8 节。",
      ),
    );
  }
  return ok(workspace);
}

export interface AccountActivityTotals {
  readonly accountId: string;
  readonly debitMinor: number;
  readonly creditMinor: number;
  readonly debitBaseMinor: number;
  readonly creditBaseMinor: number;
}

export interface LedgerReader {
  listAccountActivityTotals?(actor: ActorContext, workspaceId: string): Result<readonly AccountActivityTotals[] | null, DomainError>;
  getWorkspace(actor: ActorContext, workspaceId: string): Result<Workspace, DomainError>;
  getAccount(actor: ActorContext, accountId: string): Result<Account, DomainError>;
  listAccounts(actor: ActorContext, workspaceId: string): Result<readonly Account[], DomainError>;
  listEntries(actor: ActorContext, workspaceId: string): Result<readonly JournalEntry[], DomainError>;
  listEntryLines(actor: ActorContext, entryId: string): Result<readonly JournalLine[], DomainError>;
  listAccountLines(actor: ActorContext, accountId: string): Result<readonly JournalLine[], DomainError>;
  listSettlementLinks(actor: ActorContext, workspaceId: string): Result<readonly SettlementLink[], DomainError>;
  isPeriodLocked(actor: ActorContext, workspaceId: string, accrualPeriod: string): Result<boolean, DomainError>;
}

export interface LedgerTx extends LedgerReader {
  insertEntry(entry: JournalEntry): void;
  insertLine(line: JournalLine): void;
  insertSettlement(link: SettlementLink): void;
  updateEntry(entry: JournalEntry): void;
  updateAccount(account: Account): void;
  lockPeriod(lock: PeriodLock): void;
}

export interface LedgerStore extends LedgerReader {
  runInTransaction<T>(work: (tx: LedgerTx) => Result<T, DomainError>): Result<T, DomainError>;
}
