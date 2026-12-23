import { LEDGER_MODULE, type CommandContext } from "./commandContext";
import type { LedgerStore, LedgerTx } from "./ports/ledgerStore";
import { MoneyInputError } from "../domain/money";
import { REASON, domainError, err, type DomainError, type Result } from "../domain/result";

export function runCommand<T>(
  store: LedgerStore,
  ctx: CommandContext,
  entryKind: string,
  work: (tx: LedgerTx) => Result<T, DomainError>,
  succeed: (value: T) => void,
): Result<T, DomainError> {
  if (ctx.requestId.trim().length === 0) {
    return err(
      domainError(REASON.missingRequestId, "写入必须带 request_id。见 ARCHITECTURE.md 第 11 节与 RULES.md 第 2 节 L-01。"),
    );
  }
  let result: Result<T, DomainError>;
  try {
    result = store.runInTransaction(work);
  } catch (error) {
    if (error instanceof MoneyInputError) {
      const reason = domainError(REASON.moneyNotInteger, error.message);
      ctx.logger.error("entry_rejected", ctx.requestId, LEDGER_MODULE, {
        entry_kind: entryKind,
        reason_code: reason.reasonCode,
      });
      return err(reason);
    }
    throw error;
  }
  if (!result.ok) {
    ctx.logger.error("entry_rejected", ctx.requestId, LEDGER_MODULE, {
      entry_kind: entryKind,
      reason_code: result.error.reasonCode,
    });
    return result;
  }
  succeed(result.value);
  return result;
}
