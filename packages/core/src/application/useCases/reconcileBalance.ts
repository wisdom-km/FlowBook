import { LEDGER_MODULE, type CommandContext } from "../commandContext";
import { postBalancedPair } from "../postJournalEntry";
import type { LedgerStore, LedgerTx } from "../ports/ledgerStore";
import { runCommand } from "../runCommand";
import { nativeBalance, signedMinor } from "../../domain/accountBalance";
import { lockToBase } from "../../domain/fxLock";
import type { Account, Direction } from "../../domain/ledgerTypes";
import { addMinor, subtractMinor } from "../../domain/money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "../../domain/result";

export interface ReconcileBalanceInput {
  readonly entryId: string;
  readonly workspaceId: string;
  readonly accountId: string;
  readonly offsetAccountId: string;
  readonly txDate: string;
  readonly accrualPeriod: string;
  readonly description: string;
  readonly actualBalanceMinor: number;
  readonly exchangeRateE6?: number;
}

export interface CorrectOpeningInput {
  readonly accountId: string;
  readonly openingBalanceMinor: number;
  readonly openingRateE6?: number;
}

export interface UpdateValuationInput {
  readonly accountId: string;
  readonly balanceMinor: number;
}

function movement(account: Account, delta: number): { accountDirection: Direction; offsetDirection: Direction } {
  const increase: Direction = account.groupKind === "liability" ? "credit" : "debit";
  const decrease: Direction = increase === "credit" ? "debit" : "credit";
  return delta > 0
    ? { accountDirection: increase, offsetDirection: decrease }
    : { accountDirection: decrease, offsetDirection: increase };
}

export function reconcileBalance(
  store: LedgerStore,
  ctx: CommandContext,
  input: ReconcileBalanceInput,
): Result<{ readonly changed: boolean }, DomainError> {
  return runCommand<{ readonly changed: boolean }>(store, ctx, "reconcile", (tx) => {
    if (!Number.isSafeInteger(input.actualBalanceMinor)) {
      return err(domainError(REASON.moneyNotInteger, "真实余额必须是安全整数。见 ARCHITECTURE.md 第 9.1 节。"));
    }
    const account = tx.getAccount(ctx.actor, input.accountId);
    const offset = tx.getAccount(ctx.actor, input.offsetAccountId);
    if (!account.ok) {
      return account;
    }
    if (!offset.ok) {
      return offset;
    }
    if (offset.value.currency !== account.value.currency || offset.value.workspaceId !== account.value.workspaceId) {
      return err(domainError(REASON.currencyMismatch, "校准对方账户必须同币种且同工作区。见 ARCHITECTURE.md 第 9.1 节。"));
    }
    const lines = tx.listAccountLines(ctx.actor, account.value.id);
    if (!lines.ok) {
      return lines;
    }
    const book = nativeBalance(account.value, lines.value);
    const delta = subtractMinor(input.actualBalanceMinor, book);
    if (delta === 0) {
      return ok({ changed: false });
    }
    const amount = delta > 0 ? delta : subtractMinor(0, delta);
    const workspace = tx.getWorkspace(ctx.actor, input.workspaceId);
    if (!workspace.ok) {
      return workspace;
    }
    const locked = lockToBase(amount, account.value.currency, workspace.value.baseCurrency, input.exchangeRateE6 ?? null);
    if (!locked.ok) {
      return locked;
    }
    const directions = movement(account.value, delta);
    const posted = postBalancedPair(tx, ctx, {
      entryId: input.entryId,
      workspaceId: input.workspaceId,
      entryKind: "reconcile",
      txDate: input.txDate,
      accrualPeriod: input.accrualPeriod,
      description: input.description,
      categoryId: null,
      categoryKind: null,
      source: null,
      linkedEntryId: null,
      parentEntryId: null,
      debit: {
        lineId: `${input.entryId}:dr`,
        accountId: directions.accountDirection === "debit" ? account.value.id : offset.value.id,
        locked: locked.value,
      },
      credit: {
        lineId: `${input.entryId}:cr`,
        accountId: directions.accountDirection === "credit" ? account.value.id : offset.value.id,
        locked: locked.value,
      },
    });
    if (!posted.ok) {
      return posted;
    }
    return ok({ changed: true });
  }, () => {
    ctx.logger.info("reconcile_done", ctx.requestId, LEDGER_MODULE, { count: 1 });
  });
}

export function correctOpeningBalance(
  store: LedgerStore,
  ctx: CommandContext,
  input: CorrectOpeningInput,
): Result<Account, DomainError> {
  return runCommand(store, ctx, "reconcile", (tx) => {
    if (!Number.isSafeInteger(input.openingBalanceMinor)) {
      return err(domainError(REASON.moneyNotInteger, "期初余额必须是安全整数。见 ARCHITECTURE.md 第 9.1 节。"));
    }
    const account = tx.getAccount(ctx.actor, input.accountId);
    if (!account.ok) {
      return account;
    }
    if (account.value.archivedAt !== null) {
      return err(domainError(REASON.archivedAccount, "已归档账户禁止改期初。见 PRD.md 第 7 节。"));
    }
    const rate = input.openingRateE6 ?? account.value.openingRateE6;
    if (!Number.isSafeInteger(rate) || rate <= 0) {
      return err(domainError(REASON.rateNotPositive, "期初汇率必须是正整数。见 ARCHITECTURE.md 第 9.1 节。"));
    }
    const next: Account = { ...account.value, openingBalanceMinor: input.openingBalanceMinor, openingRateE6: rate };
    tx.updateAccount(next);
    return ok(next);
  }, () => {
    ctx.logger.info("reconcile_done", ctx.requestId, LEDGER_MODULE, { count: 1 });
  });
}

export function updateValuationBalance(
  store: LedgerStore,
  ctx: CommandContext,
  input: UpdateValuationInput,
): Result<Account, DomainError> {
  return runCommand(store, ctx, "reconcile", (tx) => {
    if (!Number.isSafeInteger(input.balanceMinor)) {
      return err(domainError(REASON.moneyNotInteger, "估值余额必须是安全整数。见 ARCHITECTURE.md 第 9.1 节。"));
    }
    const account = tx.getAccount(ctx.actor, input.accountId);
    if (!account.ok) {
      return account;
    }
    if (account.value.groupKind !== "valuation") {
      return err(domainError(REASON.groupKindRejected, "只有估值账户可以直接改余额。见 PRD.md AC-10。"));
    }
    if (account.value.archivedAt !== null) {
      return err(domainError(REASON.archivedAccount, "已归档账户禁止改余额。见 PRD.md 第 7 节。"));
    }
    const lines = tx.listAccountLines(ctx.actor, account.value.id);
    if (!lines.ok) {
      return lines;
    }
    let flow = 0;
    for (const line of lines.value) {
      flow = addMinor(flow, signedMinor(account.value.groupKind, line.direction, line.amountMinor));
    }
    const openingBalanceMinor = subtractMinor(input.balanceMinor, flow);
    const next: Account = { ...account.value, openingBalanceMinor };
    tx.updateAccount(next);
    return ok(next);
  }, () => {
    ctx.logger.info("reconcile_done", ctx.requestId, LEDGER_MODULE, { count: 1 });
  });
}
