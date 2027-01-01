import { bigintToSafeNumber, roundDivHalfAway } from "./fixedPoint";
import { convertMinor, crossRateE6, inferExchangeRateE6, type CnyPerUnitE6 } from "./currency";
import { MoneyInputError, addMinor, subtractMinor, type CurrencyCode } from "./money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";

export interface LockedAmount {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly exchangeRateE6: number;
  readonly baseAmountMinor: number;
}

function failMoney(error: unknown): Result<never, DomainError> | null {
  if (error instanceof MoneyInputError) {
    return err(domainError(REASON.moneyNotInteger, error.message));
  }
  return null;
}

export function lockToBase(
  amountMinor: number,
  currency: CurrencyCode,
  base: CurrencyCode,
  rateE6: number | null,
  table?: CnyPerUnitE6,
): Result<LockedAmount, DomainError> {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return err(domainError(REASON.nonPositiveAmount, "入账金额必须是大于 0 的整数。见 PRD.md 第 7 节。"));
  }
  const rate = rateE6 ?? (currency === base ? 1_000_000 : crossRateE6(currency, base, table));
  if (!Number.isSafeInteger(rate) || rate <= 0) {
    return err(domainError(REASON.rateNotPositive, "汇率必须是正整数。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  try {
    const baseAmountMinor = convertMinor(amountMinor, rate, currency, base);
    if (baseAmountMinor <= 0) {
      return err(domainError(REASON.nonPositiveAmount, "换算后的本位币金额必须大于 0。见 ARCHITECTURE.md 第 9.1 节。"));
    }
    return ok({ amountMinor, currency, exchangeRateE6: rate, baseAmountMinor });
  } catch (error) {
    const mapped = failMoney(error);
    if (mapped) {
      return mapped;
    }
    throw error;
  }
}

export function lockActualSettlement(
  pricedMinor: number,
  priced: CurrencyCode,
  settledMinor: number,
  settled: CurrencyCode,
  base: CurrencyCode,
): Result<{ readonly priced: LockedAmount; readonly settled: LockedAmount }, DomainError> {
  if (priced === settled) {
    if (pricedMinor !== settledMinor) {
      return err(domainError(REASON.unbalancedEntry, "同币种两边金额必须相等。见 PRD.md AC-01。"));
    }
    const locked = lockToBase(pricedMinor, priced, base, priced === base ? 1_000_000 : null);
    if (!locked.ok) {
      return locked;
    }
    return ok({ priced: locked.value, settled: locked.value });
  }
  // When the invoice is already in the base currency, its face amount is authoritative.
  if (priced === base) {
    const invoice = lockToBase(pricedMinor, priced, base, 1_000_000);
    if (!invoice.ok) return invoice;
    const rate = inferExchangeRateE6(settledMinor, settled, pricedMinor, base);
    if (!rate.ok) return rate;
    return ok({ priced: invoice.value, settled: {
      amountMinor: settledMinor, currency: settled, exchangeRateE6: rate.value, baseAmountMinor: pricedMinor,
    } });
  }
  const settledLocked = lockToBase(settledMinor, settled, base, settled === base ? 1_000_000 : null);
  if (!settledLocked.ok) {
    return settledLocked;
  }
  const implied = inferExchangeRateE6(pricedMinor, priced, settledLocked.value.baseAmountMinor, base);
  if (!implied.ok) {
    return implied;
  }
  if (!Number.isSafeInteger(pricedMinor) || pricedMinor <= 0) {
    return err(domainError(REASON.nonPositiveAmount, "计价金额必须大于 0。见 PRD.md 第 7 节。"));
  }
  return ok({
    priced: {
      amountMinor: pricedMinor,
      currency: priced,
      exchangeRateE6: implied.value,
      baseAmountMinor: settledLocked.value.baseAmountMinor,
    },
    settled: settledLocked.value,
  });
}

export function allocateBase(totalBase: number, amounts: readonly number[]): Result<readonly number[], DomainError> {
  if (amounts.length === 0 || !Number.isSafeInteger(totalBase) || totalBase <= 0) {
    return err(domainError(REASON.splitMismatch, "拆单本位币分摊缺少主单金额。见 PRD.md 第 7 节。"));
  }
  let total = 0;
  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return err(domainError(REASON.nonPositiveAmount, "拆单子行金额必须大于 0。见 PRD.md 第 7 节。"));
    }
    total = addMinor(total, amount);
  }
  const shares: number[] = [];
  let used = 0;
  for (let index = 0; index < amounts.length; index += 1) {
    const amount = amounts[index];
    if (amount === undefined) {
      return err(domainError(REASON.splitMismatch, "拆单子行缺失。见 PRD.md 第 7 节。"));
    }
    if (index === amounts.length - 1) {
      const last = subtractMinor(totalBase, used);
      if (last <= 0) {
        return err(domainError(REASON.nonPositiveAmount, "拆单本位币分摊必须大于 0。见 ARCHITECTURE.md 第 9.1 节。"));
      }
      shares.push(last);
      continue;
    }
    try {
      const share = bigintToSafeNumber(
        roundDivHalfAway(BigInt(amount) * BigInt(totalBase), BigInt(total)),
        "splitBase",
      );
      if (share <= 0) {
        return err(domainError(REASON.nonPositiveAmount, "拆单本位币分摊必须大于 0。见 ARCHITECTURE.md 第 9.1 节。"));
      }
      shares.push(share);
      used = addMinor(used, share);
    } catch (error) {
      const mapped = failMoney(error);
      if (mapped) {
        return mapped;
      }
      throw error;
    }
  }
  return ok(shares);
}
