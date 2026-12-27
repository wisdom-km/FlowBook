import type {
  Account,
  ActorContext,
  DomainError,
  JournalEntry,
  JournalLine,
  LedgerStore,
  LedgerTx,
  PeriodLock,
  RecurringRule,
  Result,
  SettlementLink,
  Workspace,
} from "@flowbook/core";
import { listMerchantOverrides as readMerchantOverrides } from "./merchantList";
import { listAttachmentEntryIds } from "./sqliteAttachmentRead";
import { migrate } from "./migrations";
import { readAccountActivityTotals } from "./sqliteAssetTotals";
import type { SqlExecutor } from "./sqlDriver";
import {
  createAccount,
  createWorkspace,
  findLatestFxRate as readLatestFxRate,
  listCategories,
  listWorkspaces,
  readAccountProfile,
  readAccountProfiles,
  saveCategory,
  type AccountDraft,
  type AuditLogRecord,
  type CategoryRecord,
  type FxRateRecord,
  type MerchantOverride,
  type NamedRecord,
  type NewWorkspace,
  type TagRecord,
} from "./sqliteCatalog";
import {
  appendAuditLog,
  findFxRate,
  findMerchantOverride,
  listAuditLogs,
  listCounterparties,
  listProjects,
  listRecurringRules,
  listTags,
  saveCounterparty,
  saveFxRate,
  saveMerchantOverride,
  saveProject,
  saveRecurringRule,
  saveTag,
} from "./sqlitePartyCatalog";
import {
  allowWorkspace,
  readAccount,
  readAccountLines,
  readAccounts,
  readEntries,
  readEntryLines,
  readPeriodLocked,
  readSettlements,
} from "./sqliteLedgerReads";
import { insertEntry, insertLine, insertSettlement, lockPeriod, updateAccount, updateEntry } from "./sqliteLedgerWrites";

class RollbackSignal extends Error {
  constructor() {
    super("事务回滚");
    this.name = "RollbackSignal";
  }
}

export class SqliteLedgerStore implements LedgerStore {
  private depth = 0;

  constructor(private readonly db: SqlExecutor) {}

  close(): void {
    this.db.closeSync();
  }

  runInTransaction<T>(work: (tx: LedgerTx) => Result<T, DomainError>): Result<T, DomainError> {
    if (this.depth !== 0) {
      throw new Error("LedgerStore 事务不能嵌套。见 ARCHITECTURE.md 第 8 节。");
    }
    let rejected: Result<T, DomainError> | null = null;
    this.depth = 1;
    try {
      let result: Result<T, DomainError> | null = null;
      this.db.withTransactionSync(() => {
        result = work(this);
        if (!result.ok) {
          rejected = result;
          throw new RollbackSignal();
        }
      });
      if (!result) {
        throw new Error("事务没有返回结果。");
      }
      return result;
    } catch (error) {
      if (rejected) {
        return rejected;
      }
      throw error;
    } finally {
      this.depth = 0;
    }
  }

  getWorkspace(actor: ActorContext, workspaceId: string): Result<Workspace, DomainError> {
    return allowWorkspace(this.db, actor, workspaceId);
  }

  getAccount(actor: ActorContext, accountId: string): Result<Account, DomainError> {
    return readAccount(this.db, actor, accountId);
  }

  listAccounts(actor: ActorContext, workspaceId: string): Result<readonly Account[], DomainError> {
    return readAccounts(this.db, actor, workspaceId);
  }

  listEntries(actor: ActorContext, workspaceId: string): Result<readonly JournalEntry[], DomainError> {
    return readEntries(this.db, actor, workspaceId);
  }

  listEntryLines(actor: ActorContext, entryId: string): Result<readonly JournalLine[], DomainError> {
    return readEntryLines(this.db, actor, entryId);
  }

  listAccountActivityTotals(actor: ActorContext, workspaceId: string) {
    return readAccountActivityTotals(this.db, actor, workspaceId);
  }

  listAccountLines(actor: ActorContext, accountId: string): Result<readonly JournalLine[], DomainError> {
    return readAccountLines(this.db, actor, accountId);
  }

  listSettlementLinks(actor: ActorContext, workspaceId: string): Result<readonly SettlementLink[], DomainError> {
    return readSettlements(this.db, actor, workspaceId);
  }

  isPeriodLocked(actor: ActorContext, workspaceId: string, accrualPeriod: string): Result<boolean, DomainError> {
    return readPeriodLocked(this.db, actor, workspaceId, accrualPeriod);
  }

  insertEntry(entry: JournalEntry): void {
    insertEntry(this.db, this.depth, entry);
  }

  insertLine(line: JournalLine): void {
    insertLine(this.db, this.depth, line);
  }

  insertSettlement(link: SettlementLink): void {
    insertSettlement(this.db, this.depth, link);
  }

  updateEntry(entry: JournalEntry): void {
    updateEntry(this.db, this.depth, entry);
  }

  updateAccount(account: Account): void {
    updateAccount(this.db, this.depth, account);
  }

  lockPeriod(lock: PeriodLock): void {
    lockPeriod(this.db, this.depth, lock);
  }

  createWorkspace(actor: ActorContext, input: NewWorkspace): Result<Workspace, DomainError> {
    return createWorkspace(this.db, this.depth, actor, input);
  }

  listWorkspaces(actor: ActorContext): Result<readonly Workspace[], DomainError> {
    return listWorkspaces(this.db, actor);
  }

  createAccount(actor: ActorContext, input: AccountDraft): Result<Account, DomainError> {
    return createAccount(this.db, this.depth, actor, input);
  }

  readAccountProfiles(actor: ActorContext, workspaceId: string): Result<readonly AccountDraft[], DomainError> {
    return readAccountProfiles(this.db, actor, workspaceId);
  }

  readAccountProfile(actor: ActorContext, accountId: string): Result<AccountDraft, DomainError> {
    return readAccountProfile(this.db, actor, accountId);
  }

  saveCategory(actor: ActorContext, input: CategoryRecord): Result<CategoryRecord, DomainError> {
    return saveCategory(this.db, this.depth, actor, input);
  }

  listCategories(actor: ActorContext, workspaceId: string): Result<readonly CategoryRecord[], DomainError> {
    return listCategories(this.db, actor, workspaceId);
  }

  saveCounterparty(actor: ActorContext, input: NamedRecord): Result<NamedRecord, DomainError> {
    return saveCounterparty(this.db, this.depth, actor, input);
  }

  listCounterparties(actor: ActorContext, workspaceId: string): Result<readonly NamedRecord[], DomainError> {
    return listCounterparties(this.db, actor, workspaceId);
  }

  saveProject(actor: ActorContext, input: NamedRecord): Result<NamedRecord, DomainError> {
    return saveProject(this.db, this.depth, actor, input);
  }

  listProjects(actor: ActorContext, workspaceId: string): Result<readonly NamedRecord[], DomainError> {
    return listProjects(this.db, actor, workspaceId);
  }

  saveTag(actor: ActorContext, input: TagRecord): Result<TagRecord, DomainError> {
    return saveTag(this.db, this.depth, actor, input);
  }

  listTags(actor: ActorContext, workspaceId: string): Result<readonly TagRecord[], DomainError> {
    return listTags(this.db, actor, workspaceId);
  }

  saveRecurringRule(actor: ActorContext, rule: RecurringRule): Result<RecurringRule, DomainError> {
    return saveRecurringRule(this.db, this.depth, actor, rule);
  }

  listRecurringRules(actor: ActorContext, workspaceId: string): Result<readonly RecurringRule[], DomainError> {
    return listRecurringRules(this.db, actor, workspaceId);
  }

  listAttachmentEntryIds(actor: ActorContext, workspaceId: string): Result<readonly string[], DomainError> {
    return listAttachmentEntryIds(this.db, actor, workspaceId);
  }

  saveFxRate(actor: ActorContext, rate: FxRateRecord): Result<FxRateRecord, DomainError> {
    return saveFxRate(this.db, this.depth, actor, rate);
  }

  findFxRate(
    actor: ActorContext,
    workspaceId: string,
    baseCurrency: string,
    quoteCurrency: string,
    rateDate: string,
  ): Result<FxRateRecord | null, DomainError> {
    return findFxRate(this.db, actor, workspaceId, baseCurrency, quoteCurrency, rateDate);
  }

  findLatestFxRate(
    actor: ActorContext,
    workspaceId: string,
    baseCurrency: string,
    quoteCurrency: string,
  ): Result<FxRateRecord | null, DomainError> {
    return readLatestFxRate(this.db, actor, workspaceId, baseCurrency, quoteCurrency);
  }

  saveMerchantOverride(actor: ActorContext, input: MerchantOverride): Result<MerchantOverride, DomainError> {
    return saveMerchantOverride(this.db, this.depth, actor, input);
  }

  findMerchantOverride(actor: ActorContext, workspaceId: string, merchantKey: string): Result<MerchantOverride | null, DomainError> {
    return findMerchantOverride(this.db, actor, workspaceId, merchantKey);
  }

  listMerchantOverrides(actor: ActorContext, workspaceId: string): Result<readonly MerchantOverride[], DomainError> {
    return readMerchantOverrides(this.db, actor, workspaceId);
  }

  appendAuditLog(actor: ActorContext, input: AuditLogRecord): Result<AuditLogRecord, DomainError> {
    return appendAuditLog(this.db, this.depth, actor, input);
  }

  listAuditLogs(actor: ActorContext, workspaceId: string): Result<readonly AuditLogRecord[], DomainError> {
    return listAuditLogs(this.db, actor, workspaceId);
  }
}

export function openSqliteLedgerStore(db: SqlExecutor): SqliteLedgerStore {
  migrate(db);
  return new SqliteLedgerStore(db);
}
