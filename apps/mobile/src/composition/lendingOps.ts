import {
  addMinor,
  nativeBalance,
  postBadDebt,
  postRepayment,
  settleLinks,
  subtractMinor,
  type ActorContext,
  type Account,
  type AppLogger,
  type JournalEntry,
  type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { commandOf } from "./controllerSupport";
import { notPosted, type PostOutcome } from "./invoicePost";
import type { AdvanceRowModel, LendingBoardModel, LoanRowModel } from "../ui/model/dailyModels";
import type { ScreenFailure } from "../ui/model/core5Models";

interface LendEnv {
  readonly store: AppLedger;
  readonly actor: ActorContext;
  readonly logger: AppLogger;
  readonly requestId: string;
  readonly nowIso: string;
  readonly entryId: () => string;
  readonly workspaces: readonly Workspace[];
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function done(requestId: string, message: string): PostOutcome {
  return {
    ok: true,
    posted: true,
    requestId,
    reasonCode: null,
    message,
    netWorthMinor: null,
    liquidMinor: null,
    valuationMinor: null,
    receivableMinor: null,
    liabilityMinor: null,
  };
}

function settledOf(store: AppLedger, actor: ActorContext, workspaceId: string, entryId: string): number | ScreenFailure {
  const links = store.listSettlementLinks(actor, workspaceId);
  if (!links.ok) {
    return fail("settlement", links.error.message);
  }
  let total = 0;
  for (const link of links.value) {
    if (link.toEntryId === entryId) {
      total = addMinor(total, link.amountMinor);
    }
  }
  return total;
}

export function readLendingBoard(env: LendEnv): LendingBoardModel | ScreenFailure {
  const personal = env.workspaces.find((item) => item.type === "personal" && item.archivedAt === null);
  const company = env.workspaces.find((item) => item.type === "company" && item.archivedAt === null);
  const home = personal ?? company;
  if (home === undefined) {
    return fail(env.requestId, "还没有账本。");
  }
  const loans: LoanRowModel[] = [];
  for (const workspace of env.workspaces) {
    const entries = env.store.listEntries(env.actor, workspace.id);
    if (!entries.ok) {
      return fail(env.requestId, entries.error.message);
    }
    const accounts = env.store.listAccounts(env.actor, workspace.id);
    if (!accounts.ok) {
      return fail(env.requestId, accounts.error.message);
    }
    const byId = new Map(accounts.value.map((account) => [account.id, account]));
    for (const entry of entries.value) {
      const row = loanRow(env, entry, byId);
      if (row === null) {
        continue;
      }
      if ("ok" in row) {
        return row;
      }
      loans.push(row);
    }
  }
  const advances = personal === undefined ? [] : openAdvances(env, personal.id);
  if (!Array.isArray(advances)) {
    return advances;
  }
  return { ok: true, currency: home.baseCurrency, loans, advances };
}

function loanRow(
  env: LendEnv,
  entry: JournalEntry,
  accounts: ReadonlyMap<string, Account>,
): LoanRowModel | ScreenFailure | null {
  if ((entry.entryKind !== "lending" && entry.entryKind !== "borrowing") || entry.parentEntryId !== null || entry.approvalStatus === "voided") {
    return null;
  }
  const lines = env.store.listEntryLines(env.actor, entry.id);
  if (!lines.ok) {
    return fail(env.requestId, lines.error.message);
  }
  const want = entry.entryKind === "lending" ? "receivable" : "liability";
  const principal = lines.value.find((line) => accounts.get(line.accountId)?.groupKind === want);
  if (principal === undefined) {
    return null;
  }
  const settled = settledOf(env.store, env.actor, entry.workspaceId, entry.id);
  if (typeof settled !== "number") {
    return fail(env.requestId, settled.message);
  }
  return {
    entryId: entry.id,
    description: entry.description,
    kind: entry.entryKind,
    principalMinor: principal.amountMinor,
    repaidMinor: settled,
    openMinor: subtractMinor(principal.amountMinor, settled),
    currency: principal.currency,
  };
}

function openAdvances(env: LendEnv, personalId: string): AdvanceRowModel[] | ScreenFailure {
  const entries = env.store.listEntries(env.actor, personalId);
  if (!entries.ok) {
    return fail(env.requestId, entries.error.message);
  }
  const accounts = env.store.listAccounts(env.actor, personalId);
  if (!accounts.ok) {
    return fail(env.requestId, accounts.error.message);
  }
  const byId = new Map(accounts.value.map((account) => [account.id, account]));
  const rows: AdvanceRowModel[] = [];
  for (const entry of entries.value) {
    if (entry.source !== "personal_advance" || entry.approvalStatus === "voided" || entry.linkedEntryId === null) {
      continue;
    }
    const lines = env.store.listEntryLines(env.actor, entry.id);
    if (!lines.ok) {
      return fail(env.requestId, lines.error.message);
    }
    const receivable = lines.value.find((line) => line.direction === "debit" && byId.get(line.accountId)?.groupKind === "receivable");
    if (receivable === undefined) {
      continue;
    }
    const settled = settledOf(env.store, env.actor, personalId, entry.id);
    if (typeof settled !== "number") {
      return fail(env.requestId, settled.message);
    }
    const open = subtractMinor(receivable.amountMinor, settled);
    if (open <= 0) {
      continue;
    }
    rows.push({
      personalEntryId: entry.id,
      description: entry.description,
      amountMinor: open,
      currency: receivable.currency,
    });
  }
  return rows;
}

export function repayLoan(env: LendEnv, workspace: Workspace, entryId: string, amountMinor: number, cashAccountId: string): PostOutcome {
  const entry = findEntry(env, workspace.id, entryId);
  if (!entry.ok) {
    return notPosted(env.requestId, entry.reasonCode, entry.message);
  }
  const lines = env.store.listEntryLines(env.actor, entryId);
  if (!lines.ok) {
    return notPosted(env.requestId, lines.error.reasonCode, lines.error.message);
  }
  const accounts = env.store.listAccounts(env.actor, workspace.id);
  if (!accounts.ok) {
    return notPosted(env.requestId, accounts.error.reasonCode, accounts.error.message);
  }
  const byId = new Map(accounts.value.map((account) => [account.id, account]));
  const want = entry.entry.entryKind === "borrowing" ? "liability" : "receivable";
  const principal = lines.value.find((line) => byId.get(line.accountId)?.groupKind === want);
  if (principal === undefined) {
    return notPosted(env.requestId, "not_found", "找不到这笔借贷的本金账户。");
  }
  const posted = postRepayment(env.store, commandOf(env.actor, env.logger, env.requestId, env.nowIso), {
    entryId: env.entryId(),
    workspaceId: workspace.id,
    txDate: env.nowIso.slice(0, 10),
    accrualPeriod: env.nowIso.slice(0, 7),
    description: entry.entry.description,
    cashAccountId,
    principalAccountId: principal.accountId,
    amountMinor,
    originalEntryId: entryId,
    linkId: env.entryId(),
  });
  if (!posted.ok) {
    return notPosted(env.requestId, posted.error.reasonCode, posted.error.message);
  }
  return done(env.requestId, "已记一笔还款");
}

export function writeOffLoan(env: LendEnv, workspace: Workspace, entryId: string, amountMinor: number): PostOutcome {
  const accounts = env.store.listAccounts(env.actor, workspace.id);
  if (!accounts.ok) {
    return notPosted(env.requestId, accounts.error.reasonCode, accounts.error.message);
  }
  const lines = env.store.listEntryLines(env.actor, entryId);
  if (!lines.ok) {
    return notPosted(env.requestId, lines.error.reasonCode, lines.error.message);
  }
  const receivable = lines.value.find((line) => accounts.value.find((account) => account.id === line.accountId)?.groupKind === "receivable");
  const sink = accounts.value.find((account) => account.archivedAt === null && !account.includeInNetWorth && account.id !== receivable?.accountId);
  if (receivable === undefined || sink === undefined) {
    return notPosted(env.requestId, "not_found", "转坏账需要应收账户和一个不计入净资产的账户。");
  }
  const posted = postBadDebt(env.store, commandOf(env.actor, env.logger, env.requestId, env.nowIso), {
    entryId: env.entryId(),
    workspaceId: workspace.id,
    txDate: env.nowIso.slice(0, 10),
    accrualPeriod: env.nowIso.slice(0, 7),
    description: "转坏账",
    receivableAccountId: receivable.accountId,
    sinkAccountId: sink.id,
    originalEntryId: entryId,
    linkId: env.entryId(),
    amountMinor,
  });
  if (!posted.ok) {
    return notPosted(env.requestId, posted.error.reasonCode, posted.error.message);
  }
  return done(env.requestId, "已转坏账");
}

export function settleSelected(env: LendEnv, personalEntryIds: readonly string[]): PostOutcome {
  const personal = env.workspaces.find((item) => item.type === "personal" && item.archivedAt === null);
  const company = env.workspaces.find((item) => item.type === "company" && item.archivedAt === null);
  if (personal === undefined || company === undefined) {
    return notPosted(env.requestId, "not_found", "公私垫付需要个人和公司两个账本。");
  }
  const items = [];
  for (const personalEntryId of personalEntryIds) {
    const personalEntry = findEntry(env, personal.id, personalEntryId);
    if (!personalEntry.ok) {
      return notPosted(env.requestId, personalEntry.reasonCode, personalEntry.message);
    }
    const companyEntryId = personalEntry.entry.linkedEntryId;
    if (companyEntryId === null) {
      return notPosted(env.requestId, "not_found", "这笔垫付没有对应的公司分录。");
    }
    const personalLines = env.store.listEntryLines(env.actor, personalEntryId);
    const companyLines = env.store.listEntryLines(env.actor, companyEntryId);
    const personalAccounts = env.store.listAccounts(env.actor, personal.id);
    const companyAccounts = env.store.listAccounts(env.actor, company.id);
    if (!personalLines.ok || !companyLines.ok || !personalAccounts.ok || !companyAccounts.ok) {
      return notPosted(env.requestId, "not_found", "垫付账户没有读出来。");
    }
    const receivable = lineAccount(personalLines.value, personalAccounts.value, "receivable");
    const cash = lineAccount(personalLines.value, personalAccounts.value, "liquid");
    const payable = lineAccount(companyLines.value, companyAccounts.value, "liability");
    const companyCash = companyAccounts.value.find((account) => account.groupKind === "liquid" && account.includeInNetWorth && account.archivedAt === null);
    if (receivable === undefined || cash === undefined || payable === undefined || companyCash === undefined) {
      return notPosted(env.requestId, "not_found", "垫付两边的收付账户还不齐。");
    }
    const open = nativeOpen(env, personal.id, personalEntryId, receivable);
    if (typeof open !== "number") {
      return notPosted(env.requestId, "not_found", open.message);
    }
    items.push({
      linkId: env.entryId(),
      amountMinor: open,
      personalAdvanceEntryId: personalEntryId,
      companyAdvanceEntryId: companyEntryId,
      personalSettleEntryId: env.entryId(),
      companySettleEntryId: env.entryId(),
      personalCashAccountId: cash,
      personalReceivableAccountId: receivable,
      companyCashAccountId: companyCash.id,
      companyPayableAccountId: payable,
    });
  }
  const posted = settleLinks(env.store, commandOf(env.actor, env.logger, env.requestId, env.nowIso), {
    txDate: env.nowIso.slice(0, 10),
    accrualPeriod: env.nowIso.slice(0, 7),
    description: "垫付核销",
    personalWorkspaceId: personal.id,
    companyWorkspaceId: company.id,
    items,
  });
  if (!posted.ok) {
    return notPosted(env.requestId, posted.error.reasonCode, posted.error.message);
  }
  return done(env.requestId, "已打包核销");
}

function lineAccount(
  lines: readonly { readonly accountId: string; readonly direction: string }[],
  accounts: readonly Account[],
  groupKind: Account["groupKind"],
): string | undefined {
  return lines.find((line) => accounts.find((account) => account.id === line.accountId)?.groupKind === groupKind)?.accountId;
}

function nativeOpen(env: LendEnv, workspaceId: string, entryId: string, accountId: string): number | ScreenFailure {
  const lines = env.store.listEntryLines(env.actor, entryId);
  if (!lines.ok) {
    return fail(env.requestId, lines.error.message);
  }
  const line = lines.value.find((item) => item.accountId === accountId);
  const settled = settledOf(env.store, env.actor, workspaceId, entryId);
  if (line === undefined || typeof settled !== "number") {
    return fail(env.requestId, "垫付余额没有算出来。");
  }
  return subtractMinor(line.amountMinor, settled);
}

function findEntry(
  env: LendEnv,
  workspaceId: string,
  entryId: string,
): { ok: true; entry: JournalEntry } | { ok: false; reasonCode: string; message: string } {
  const entries = env.store.listEntries(env.actor, workspaceId);
  if (!entries.ok) {
    return { ok: false, reasonCode: entries.error.reasonCode, message: entries.error.message };
  }
  const entry = entries.value.find((item) => item.id === entryId);
  if (entry === undefined) {
    return { ok: false, reasonCode: "not_found", message: "找不到这笔记录。" };
  }
  return { ok: true, entry };
}

