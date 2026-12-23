import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { REASON, ok, type ActorContext, type DomainError, type JournalEntry, type RecurringRule, type Result } from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import type { AccountDraft, CategoryRecord, NamedRecord, TagRecord } from "../src/adapters/sqlite/sqliteCatalog";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const DAY = "2026-12-23";
const NOW = "2026-12-24T00:00:00.000Z";
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) {
    throw new Error(`${result.error.reasonCode}: ${result.error.message}`);
  }
  return result.value;
}

function reason(result: Result<unknown, DomainError>): string {
  if (result.ok) {
    throw new Error("期望拒绝，但写入成功了。");
  }
  return result.error.reasonCode;
}

function openBooks(): { store: SqliteLedgerStore; actor: ActorContext } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-upsert-"));
  const store = openSqliteLedgerStore(openNodeSqlExecutor(path.join(dir, "ledger.db")));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-a", "ws-b"] };
  for (const id of ["ws-a", "ws-b"] as const) {
    must(store.createWorkspace(actor, {
      id,
      type: "personal",
      name: id,
      baseCurrency: "CNY",
      themeKey: null,
      defaultAccountId: null,
      createdAt: NOW,
      archivedAt: null,
    }));
  }
  const account = (id: string, workspaceId: string): AccountDraft => ({
    id,
    workspaceId,
    groupKind: "liquid",
    name: id,
    currency: "CNY",
    includeInNetWorth: true,
    openingBalanceMinor: 0,
    openingRateE6: 1_000_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    subtype: null,
    bankPresetCode: null,
    cardLast4: null,
    creditLimitMinor: null,
  });
  must(store.createAccount(actor, account("cash-a", "ws-a")));
  must(store.createAccount(actor, account("cash-b", "ws-b")));
  return { store, actor };
}

function category(id: string, workspaceId: string, name: string, archivedAt: string | null): CategoryRecord {
  return { id, workspaceId, kind: "expense", name, iconKey: null, archivedAt };
}

function named(id: string, workspaceId: string, name: string, archivedAt: string | null): NamedRecord {
  return { id, workspaceId, name, archivedAt };
}

function rule(id: string, workspaceId: string, accountId: string, patch: Partial<RecurringRule> = {}): RecurringRule {
  return {
    id,
    workspaceId,
    name: "月费",
    ruleKind: "subscription",
    mode: "floating_draft",
    billingCycle: "monthly",
    intervalDays: null,
    accountId,
    currency: "CNY",
    amountMinor: 2_000,
    nextRunDate: "2026-12-30",
    autoRenew: false,
    trialEndDate: null,
    toCancel: false,
    remindDaysBefore: 2,
    status: "active",
    lastActualAmountMinor: null,
    ...patch,
  };
}

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("sqlite catalog upserts", () => {
  it("updates the same workspace and refuses to overwrite another workspace id", () => {
    const { store, actor } = openBooks();
    must(store.saveCategory(actor, category("cat-1", "ws-a", "餐饮", null)));
    must(store.saveCategory(actor, category("cat-1", "ws-a", "餐饮归档", NOW)));
    must(store.saveCounterparty(actor, named("cp-1", "ws-a", "甲", null)));
    must(store.saveCounterparty(actor, named("cp-1", "ws-a", "甲归档", NOW)));
    must(store.saveProject(actor, named("prj-1", "ws-a", "项目", null)));
    must(store.saveProject(actor, named("prj-1", "ws-a", "项目归档", NOW)));
    const tag: TagRecord = { id: "tag-1", workspaceId: "ws-a", name: "出差" };
    must(store.saveTag(actor, tag));
    must(store.saveTag(actor, { ...tag, name: "已归档出差" }));
    must(store.saveRecurringRule(actor, rule("rule-1", "ws-a", "cash-a")));
    must(store.saveRecurringRule(actor, rule("rule-1", "ws-a", "cash-a", {
      nextRunDate: "2027-01-30",
      toCancel: true,
      status: "cancelled",
      lastActualAmountMinor: 1_800,
    })));

    const categories = must(store.listCategories(actor, "ws-a"));
    expect(categories).toEqual([category("cat-1", "ws-a", "餐饮归档", NOW)]);
    expect(must(store.listCounterparties(actor, "ws-a"))).toEqual([named("cp-1", "ws-a", "甲归档", NOW)]);
    expect(must(store.listProjects(actor, "ws-a"))).toEqual([named("prj-1", "ws-a", "项目归档", NOW)]);
    expect(must(store.listTags(actor, "ws-a"))).toEqual([{ id: "tag-1", workspaceId: "ws-a", name: "已归档出差" }]);
    const saved = must(store.listRecurringRules(actor, "ws-a"))[0];
    expect(saved?.nextRunDate).toBe("2027-01-30");
    expect(saved?.toCancel).toBe(true);
    expect(saved?.status).toBe("cancelled");
    expect(saved?.lastActualAmountMinor).toBe(1_800);
    expect(saved?.workspaceId).toBe("ws-a");

    expect(reason(store.saveCategory(actor, category("cat-1", "ws-b", "跨账本", null)))).toBe(REASON.workspaceForbidden);
    expect(reason(store.saveCounterparty(actor, named("cp-1", "ws-b", "跨账本", null)))).toBe(REASON.workspaceForbidden);
    expect(reason(store.saveProject(actor, named("prj-1", "ws-b", "跨账本", null)))).toBe(REASON.workspaceForbidden);
    expect(reason(store.saveTag(actor, { id: "tag-1", workspaceId: "ws-b", name: "跨账本" }))).toBe(REASON.workspaceForbidden);
    expect(reason(store.saveRecurringRule(actor, rule("rule-1", "ws-b", "cash-b")))).toBe(REASON.workspaceForbidden);
    expect(must(store.listCategories(actor, "ws-a"))[0]?.name).toBe("餐饮归档");
    expect(must(store.listCategories(actor, "ws-b"))).toEqual([]);
    expect(must(store.listRecurringRules(actor, "ws-b"))).toEqual([]);
  });

  it("rejects a foreign account, category, entry, or account rewrite and leaves no row", () => {
    const { store, actor } = openBooks();
    must(store.saveCategory(actor, category("cat-b", "ws-b", "乙类", null)));
    expect(reason(store.saveRecurringRule(actor, rule("rule-x", "ws-a", "cash-b")))).toBe(REASON.workspaceForbidden);
    expect(reason(store.saveRecurringRule(actor, rule("rule-y", "ws-a", "missing-account")))).toBe(REASON.notFound);
    expect(must(store.listRecurringRules(actor, "ws-a"))).toEqual([]);
    expect(reason(store.saveMerchantOverride(actor, {
      id: "m-foreign",
      workspaceId: "ws-a",
      merchantKey: "foreign-shop",
      categoryId: "cat-b",
      updatedAt: NOW,
    }))).toBe(REASON.workspaceForbidden);
    expect(reason(store.saveMerchantOverride(actor, {
      id: "m-missing",
      workspaceId: "ws-a",
      merchantKey: "missing-shop",
      categoryId: "missing-cat",
      updatedAt: NOW,
    }))).toBe(REASON.notFound);
    expect(must(store.findMerchantOverride(actor, "ws-a", "foreign-shop"))).toBeNull();
    expect(must(store.findMerchantOverride(actor, "ws-a", "missing-shop"))).toBeNull();
    expect(must(store.findMerchantOverride(actor, "ws-b", "foreign-shop"))).toBeNull();

    const entry: JournalEntry = {
      id: "entry-1",
      workspaceId: "ws-a",
      entryKind: "standard",
      approvalStatus: "posted",
      txDate: DAY,
      accrualPeriod: "2026-12",
      description: "原描述",
      categoryId: null,
      categoryKind: null,
      source: null,
      importFingerprint: null,
      linkedEntryId: null,
      parentEntryId: null,
      lockedAt: null,
      createdBy: "user-1",
      approvedBy: null,
    };
    must(store.runInTransaction((tx) => {
      tx.insertEntry(entry);
      return ok("saved");
    }));
    expect(() =>
      store.runInTransaction((tx) => {
        tx.updateEntry({ ...entry, workspaceId: "ws-b", description: "跨账本" });
        return ok("updated");
      }),
    ).toThrow("要更新的分录不存在。");
    expect(must(store.listEntries(actor, "ws-a"))[0]?.description).toBe("原描述");
    expect(must(store.listEntries(actor, "ws-b"))).toEqual([]);

    const account = must(store.getAccount(actor, "cash-a"));
    must(store.runInTransaction((tx) => {
      tx.updateAccount({ ...account, name: "现金甲" });
      return ok("renamed");
    }));
    expect(must(store.getAccount(actor, "cash-a")).name).toBe("现金甲");
    expect(() =>
      store.runInTransaction((tx) => {
        tx.updateAccount({ ...account, workspaceId: "ws-b", name: "被搬走" });
        return ok("moved");
      }),
    ).toThrow("要更新的账户不存在。");
    expect(must(store.getAccount(actor, "cash-a")).name).toBe("现金甲");
    expect(must(store.getAccount(actor, "cash-a")).workspaceId).toBe("ws-a");
  });
});
