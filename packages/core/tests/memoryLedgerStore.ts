import type {
  Account,
  ActorContext,
  JournalEntry,
  JournalLine,
  PeriodLock,
  SettlementLink,
  Workspace,
} from "../src/domain/ledgerTypes";
import { REASON, domainError, err, type DomainError, type Result } from "../src/domain/result";
import { authorizeWorkspace, type LedgerStore, type LedgerTx } from "../src/application/ports/ledgerStore";

interface LedgerState {
  workspaces: Workspace[];
  accounts: Account[];
  entries: JournalEntry[];
  lines: JournalLine[];
  settlements: SettlementLink[];
  locks: PeriodLock[];
}

function emptyState(): LedgerState {
  return { workspaces: [], accounts: [], entries: [], lines: [], settlements: [], locks: [] };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MemoryLedgerStore implements LedgerStore {
  private state: LedgerState = emptyState();
  private depth = 0;

  seed(input: Partial<LedgerState>): void {
    this.state = {
      workspaces: [...this.state.workspaces, ...clone(input.workspaces ?? [])],
      accounts: [...this.state.accounts, ...clone(input.accounts ?? [])],
      entries: [...this.state.entries, ...clone(input.entries ?? [])],
      lines: [...this.state.lines, ...clone(input.lines ?? [])],
      settlements: [...this.state.settlements, ...clone(input.settlements ?? [])],
      locks: [...this.state.locks, ...clone(input.locks ?? [])],
    };
  }

  inspect(): LedgerState {
    return clone(this.state);
  }

  runInTransaction<T>(work: (tx: LedgerTx) => Result<T, DomainError>): Result<T, DomainError> {
    if (this.depth !== 0) {
      throw new Error("LedgerStore 事务不能嵌套。见 ARCHITECTURE.md 第 8 节。");
    }
    const snapshot = clone(this.state);
    this.depth = 1;
    try {
      const result = work(this);
      if (!result.ok) {
        this.state = snapshot;
      }
      return result;
    } catch (error) {
      this.state = snapshot;
      throw error;
    } finally {
      this.depth = 0;
    }
  }

  getWorkspace(actor: ActorContext, workspaceId: string): Result<Workspace, DomainError> {
    const workspace = this.state.workspaces.find((item) => item.id === workspaceId);
    const allowed = authorizeWorkspace(actor, workspace, workspaceId);
    if (!allowed.ok) {
      return allowed;
    }
    return okWorkspace(allowed.value);
  }

  getAccount(actor: ActorContext, accountId: string): Result<Account, DomainError> {
    const account = this.state.accounts.find((item) => item.id === accountId);
    if (!account) {
      return err(domainError(REASON.notFound, "账户不存在。"));
    }
    const allowed = this.getWorkspace(actor, account.workspaceId);
    if (!allowed.ok) {
      return allowed;
    }
    return okAccount(account);
  }

  listAccounts(actor: ActorContext, workspaceId: string): Result<readonly Account[], DomainError> {
    const allowed = this.getWorkspace(actor, workspaceId);
    if (!allowed.ok) {
      return allowed;
    }
    return okList(this.state.accounts.filter((account) => account.workspaceId === workspaceId));
  }

  listEntries(actor: ActorContext, workspaceId: string): Result<readonly JournalEntry[], DomainError> {
    const allowed = this.getWorkspace(actor, workspaceId);
    if (!allowed.ok) {
      return allowed;
    }
    return okList(this.state.entries.filter((entry) => entry.workspaceId === workspaceId));
  }

  listEntryLines(actor: ActorContext, entryId: string): Result<readonly JournalLine[], DomainError> {
    const entry = this.state.entries.find((item) => item.id === entryId);
    if (!entry) {
      return err(domainError(REASON.notFound, "分录不存在。"));
    }
    const allowed = this.getWorkspace(actor, entry.workspaceId);
    if (!allowed.ok) {
      return allowed;
    }
    return okList(this.state.lines.filter((line) => line.entryId === entryId));
  }

  listAccountLines(actor: ActorContext, accountId: string): Result<readonly JournalLine[], DomainError> {
    const account = this.getAccount(actor, accountId);
    if (!account.ok) {
      return account;
    }
    return okList(this.state.lines.filter((line) => line.accountId === accountId));
  }

  listSettlementLinks(actor: ActorContext, workspaceId: string): Result<readonly SettlementLink[], DomainError> {
    const allowed = this.getWorkspace(actor, workspaceId);
    if (!allowed.ok) {
      return allowed;
    }
    return okList(this.state.settlements.filter((link) => link.workspaceId === workspaceId &&
      !this.state.entries.some(entry => entry.id === link.fromEntryId && entry.approvalStatus === "voided")));
  }

  isPeriodLocked(actor: ActorContext, workspaceId: string, accrualPeriod: string): Result<boolean, DomainError> {
    const allowed = this.getWorkspace(actor, workspaceId);
    if (!allowed.ok) {
      return allowed;
    }
    return okFlag(this.state.locks.some((lock) => lock.workspaceId === workspaceId && lock.accrualPeriod === accrualPeriod));
  }

  insertEntry(entry: JournalEntry): void {
    this.requireWrite();
    if (this.state.entries.some((item) => item.id === entry.id)) {
      throw new Error("分录 id 重复。");
    }
    this.state.entries.push(clone(entry));
  }

  insertLine(line: JournalLine): void {
    this.requireWrite();
    if (this.state.lines.some((item) => item.id === line.id)) {
      throw new Error("分录行 id 重复。");
    }
    this.state.lines.push(clone(line));
  }

  insertSettlement(link: SettlementLink): void {
    this.requireWrite();
    if (this.state.settlements.some((item) => item.id === link.id)) {
      throw new Error("核销 id 重复。");
    }
    this.state.settlements.push(clone(link));
  }

  updateEntry(entry: JournalEntry): void {
    this.requireWrite();
    const index = this.state.entries.findIndex((item) => item.id === entry.id);
    if (index < 0) {
      throw new Error("要更新的分录不存在。");
    }
    this.state.entries[index] = clone(entry);
  }

  updateAccount(account: Account): void {
    this.requireWrite();
    const index = this.state.accounts.findIndex((item) => item.id === account.id);
    if (index < 0) {
      throw new Error("要更新的账户不存在。");
    }
    this.state.accounts[index] = clone(account);
  }

  lockPeriod(lock: PeriodLock): void {
    this.requireWrite();
    this.state.locks.push(clone(lock));
    this.state.entries = this.state.entries.map((entry) =>
      entry.workspaceId === lock.workspaceId && entry.accrualPeriod === lock.accrualPeriod
        ? { ...entry, lockedAt: entry.lockedAt ?? lock.lockedAt }
        : entry,
    );
  }

  private requireWrite(): void {
    if (this.depth === 0) {
      throw new Error("账本写入必须放在 runInTransaction 里。见 ARCHITECTURE.md 第 8 节。");
    }
  }
}

function okWorkspace(value: Workspace): Result<Workspace, DomainError> {
  return { ok: true, value: clone(value) };
}

function okAccount(value: Account): Result<Account, DomainError> {
  return { ok: true, value: clone(value) };
}

function okList<T>(value: readonly T[]): Result<readonly T[], DomainError> {
  return { ok: true, value: clone(value) };
}

function okFlag(value: boolean): Result<boolean, DomainError> {
  return { ok: true, value };
}
