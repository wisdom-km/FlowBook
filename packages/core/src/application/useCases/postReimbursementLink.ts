import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import { openPrincipal, postBalancedPair, requireOpenOriginal } from "../postJournalEntry";
import type { LedgerStore, LedgerTx } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { lockToBase, type LockedAmount } from "../../domain/fxLock";
import type { JournalEntry } from "../../domain/ledgerTypes";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";

interface BookRef {
  readonly entryId: string;
  readonly workspaceId: string;
}

export interface PersonalAdvanceInput {
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly amountMinor: number;
  readonly personal: BookRef & { readonly cashAccountId: string; readonly receivableAccountId: string };
  readonly company: BookRef & { readonly expenseAccountId: string; readonly payableAccountId: string };
}

export interface ShareholderLoanInput {
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly amountMinor: number;
  readonly personal: BookRef & { readonly cashAccountId: string; readonly receivableAccountId: string };
  readonly company: BookRef & { readonly cashAccountId: string; readonly liabilityAccountId: string };
}

export interface SettleItemInput {
  readonly linkId: string;
  readonly amountMinor: number;
  readonly personalAdvanceEntryId: string;
  readonly companyAdvanceEntryId: string;
  readonly personalSettleEntryId: string;
  readonly companySettleEntryId: string;
  readonly personalCashAccountId: string;
  readonly personalReceivableAccountId: string;
  readonly companyCashAccountId: string;
  readonly companyPayableAccountId: string;
}

export interface SettleLinksInput {
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly personalWorkspaceId: string;
  readonly companyWorkspaceId: string;
  readonly items: readonly SettleItemInput[];
}

function baseAmount(
  tx: LedgerTx,
  ctx: CommandContext,
  workspaceId: string,
  accountId: string,
  amountMinor: number,
): Result<LockedAmount, DomainError> {
  const workspace = tx.getWorkspace(ctx.actor, workspaceId);
  const account = tx.getAccount(ctx.actor, accountId);
  if (!workspace.ok) {
    return workspace;
  }
  if (!account.ok) {
    return account;
  }
  if (account.value.currency !== workspace.value.baseCurrency) {
    return err(domainError(REASON.currencyMismatch, "本期垫付联动只接受本位币账户。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  return lockToBase(amountMinor, account.value.currency, workspace.value.baseCurrency, 1_000_000);
}

function postSide(
  tx: LedgerTx,
  ctx: CommandContext,
  input: {
    readonly entryId: string;
    readonly workspaceId: string;
    readonly txDate: string;
    readonly accrualPeriod: string;
    readonly description: string;
    readonly source: string;
    readonly linkedEntryId: string;
    readonly categoryKind: "expense" | null;
    readonly debitAccountId: string;
    readonly creditAccountId: string;
    readonly locked: LockedAmount;
  },
): Result<JournalEntry, DomainError> {
  return postBalancedPair(tx, ctx, {
    entryId: input.entryId,
    workspaceId: input.workspaceId,
    entryKind: "reimbursement_link",
    txDate: input.txDate,
    accrualPeriod: input.accrualPeriod,
    description: input.description,
    categoryId: null,
    categoryKind: input.categoryKind,
    source: input.source,
    linkedEntryId: input.linkedEntryId,
    parentEntryId: null,
    debit: { lineId: `${input.entryId}:dr`, accountId: input.debitAccountId, locked: input.locked },
    credit: { lineId: `${input.entryId}:cr`, accountId: input.creditAccountId, locked: input.locked },
  });
}

export function postPersonalAdvance(
  store: LedgerStore,
  ctx: CommandContext,
  input: PersonalAdvanceInput,
): Result<{ readonly personal: JournalEntry; readonly company: JournalEntry }, DomainError> {
  return runCommand(store, ctx, "reimbursement_link", (tx) => {
    const locked = baseAmount(tx, ctx, input.personal.workspaceId, input.personal.cashAccountId, input.amountMinor);
    if (!locked.ok) {
      return locked;
    }
    const personal = postSide(tx, ctx, {
      entryId: input.personal.entryId,
      workspaceId: input.personal.workspaceId,
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      source: "personal_advance",
      linkedEntryId: input.company.entryId,
      categoryKind: null,
      debitAccountId: input.personal.receivableAccountId,
      creditAccountId: input.personal.cashAccountId,
      locked: locked.value,
    });
    if (!personal.ok) {
      return personal;
    }
    const company = postSide(tx, ctx, {
      entryId: input.company.entryId,
      workspaceId: input.company.workspaceId,
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      source: "personal_advance",
      linkedEntryId: input.personal.entryId,
      categoryKind: "expense",
      debitAccountId: input.company.expenseAccountId,
      creditAccountId: input.company.payableAccountId,
      locked: locked.value,
    });
    if (!company.ok) {
      return company;
    }
    return ok({ personal: personal.value, company: company.value });
  }, () => {
    ctx.logger.info("entry_saved", ctx.requestId, LEDGER_MODULE, { entry_kind: "reimbursement_link" });
  });
}

export function postShareholderLoan(
  store: LedgerStore,
  ctx: CommandContext,
  input: ShareholderLoanInput,
): Result<{ readonly personal: JournalEntry; readonly company: JournalEntry }, DomainError> {
  return runCommand(store, ctx, "reimbursement_link", (tx) => {
    const locked = baseAmount(tx, ctx, input.personal.workspaceId, input.personal.cashAccountId, input.amountMinor);
    if (!locked.ok) {
      return locked;
    }
    const personal = postSide(tx, ctx, {
      entryId: input.personal.entryId,
      workspaceId: input.personal.workspaceId,
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      source: "shareholder_loan",
      linkedEntryId: input.company.entryId,
      categoryKind: null,
      debitAccountId: input.personal.receivableAccountId,
      creditAccountId: input.personal.cashAccountId,
      locked: locked.value,
    });
    if (!personal.ok) {
      return personal;
    }
    const company = postSide(tx, ctx, {
      entryId: input.company.entryId,
      workspaceId: input.company.workspaceId,
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      source: "shareholder_loan",
      linkedEntryId: input.personal.entryId,
      categoryKind: null,
      debitAccountId: input.company.cashAccountId,
      creditAccountId: input.company.liabilityAccountId,
      locked: locked.value,
    });
    if (!company.ok) {
      return company;
    }
    return ok({ personal: personal.value, company: company.value });
  }, () => {
    ctx.logger.info("entry_saved", ctx.requestId, LEDGER_MODULE, { entry_kind: "reimbursement_link" });
  });
}

function settleOne(tx: LedgerTx, ctx: CommandContext, input: SettleLinksInput, item: SettleItemInput): Result<void, DomainError> {
  const personalAdvance = requireOpenOriginal(tx, ctx, input.personalWorkspaceId, item.personalAdvanceEntryId);
  if (!personalAdvance.ok) {
    return personalAdvance;
  }
  const companyAdvance = requireOpenOriginal(tx, ctx, input.companyWorkspaceId, item.companyAdvanceEntryId);
  if (!companyAdvance.ok) {
    return companyAdvance;
  }
  const mutual =
    personalAdvance.value.linkedEntryId === companyAdvance.value.id &&
    companyAdvance.value.linkedEntryId === personalAdvance.value.id;
  if (!mutual) {
    return err(domainError(REASON.notFound, "公司垫付分录与个人垫付没有互指。见 PRD.md AC-06。"));
  }
  const personalOpen = openPrincipal(
    tx,
    ctx,
    input.personalWorkspaceId,
    item.personalAdvanceEntryId,
    item.personalReceivableAccountId,
  );
  if (!personalOpen.ok) {
    return personalOpen;
  }
  if (item.amountMinor > personalOpen.value) {
    return err(domainError(REASON.openAmountExceeded, "核销金额超过未结垫付。见 PRD.md AC-06。"));
  }
  const companyOpen = openPrincipal(
    tx,
    ctx,
    input.companyWorkspaceId,
    item.companyAdvanceEntryId,
    item.companyPayableAccountId,
  );
  if (!companyOpen.ok) {
    return companyOpen;
  }
  if (item.amountMinor > companyOpen.value) {
    return err(domainError(REASON.openAmountExceeded, "核销金额超过公司侧未结垫付。见 PRD.md AC-06。"));
  }
  const locked = baseAmount(tx, ctx, input.personalWorkspaceId, item.personalCashAccountId, item.amountMinor);
  if (!locked.ok) {
    return locked;
  }
  const personal = postSide(tx, ctx, {
    entryId: item.personalSettleEntryId,
    workspaceId: input.personalWorkspaceId,
    txDate: input.txDate,
    accrualPeriod: input.accrualPeriod,
    description: input.description,
    source: "personal_advance",
    linkedEntryId: item.companySettleEntryId,
    categoryKind: null,
    debitAccountId: item.personalCashAccountId,
    creditAccountId: item.personalReceivableAccountId,
    locked: locked.value,
  });
  if (!personal.ok) {
    return personal;
  }
  const company = postSide(tx, ctx, {
    entryId: item.companySettleEntryId,
    workspaceId: input.companyWorkspaceId,
    txDate: input.txDate,
    accrualPeriod: input.accrualPeriod,
    description: input.description,
    source: "personal_advance",
    linkedEntryId: item.personalSettleEntryId,
    categoryKind: null,
    debitAccountId: item.companyPayableAccountId,
    creditAccountId: item.companyCashAccountId,
    locked: locked.value,
  });
  if (!company.ok) {
    return company;
  }
  tx.insertSettlement({
    id: `${item.linkId}:p`,
    workspaceId: input.personalWorkspaceId,
    fromEntryId: item.personalSettleEntryId,
    toEntryId: item.personalAdvanceEntryId,
    amountMinor: item.amountMinor,
  });
  tx.insertSettlement({
    id: `${item.linkId}:c`,
    workspaceId: input.companyWorkspaceId,
    fromEntryId: item.companySettleEntryId,
    toEntryId: item.companyAdvanceEntryId,
    amountMinor: item.amountMinor,
  });
  return ok(undefined);
}

export function settleLinks(
  store: LedgerStore,
  ctx: CommandContext,
  input: SettleLinksInput,
): Result<{ readonly count: number }, DomainError> {
  return runCommand(store, ctx, "reimbursement_link", (tx) => {
    if (input.items.length === 0) {
      return err(domainError(REASON.notFound, "核销至少选择一笔垫付。见 PRD.md AC-06。"));
    }
    for (const item of input.items) {
      const posted = settleOne(tx, ctx, input, item);
      if (!posted.ok) {
        return posted;
      }
    }
    return ok({ count: input.items.length });
  }, (value) => {
    ctx.logger.info("settlement_done", ctx.requestId, LEDGER_MODULE, { count: value.count });
  });
}
