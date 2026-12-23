import { bigintToSafeNumber, roundDivHalfAway } from "./fixedPoint";
import { MoneyInputError, addMinor } from "./money";
import { REASON, domainError, err, ok, type DomainError, type Result } from "./result";

export interface TaxTemplate {
  readonly name: string;
  readonly taxRateBps: number;
}

export const TAX_TEMPLATES: readonly TaxTemplate[] = [
  { name: "0%", taxRateBps: 0 },
  { name: "1%", taxRateBps: 100 },
  { name: "3%", taxRateBps: 300 },
  { name: "6%", taxRateBps: 600 },
  { name: "9%", taxRateBps: 900 },
  { name: "13%", taxRateBps: 1300 },
];

export interface TaxBreakdown {
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly grossMinor: number;
  readonly taxRateBps: number;
}

export interface InvoiceTotals {
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly grossMinor: number;
  readonly taxRateBps?: number;
}

function requireMinor(value: number, label: string): Result<number, DomainError> {
  if (!Number.isSafeInteger(value)) {
    return err(domainError(REASON.moneyNotInteger, `${label} 必须是安全整数。见 ARCHITECTURE.md 第 9.1 节。`));
  }
  return ok(value);
}

export function calculateTaxBreakdown(netMinor: number, taxRateBps: number): Result<TaxBreakdown, DomainError> {
  const net = requireMinor(netMinor, "netMinor");
  if (!net.ok) {
    return net;
  }
  if (!Number.isSafeInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10_000) {
    return err(domainError(REASON.rateNotPositive, "税率必须是 0 到 10000 的万分比整数。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  let taxMinor: number;
  try {
    taxMinor = bigintToSafeNumber(roundDivHalfAway(BigInt(netMinor) * BigInt(taxRateBps), 10_000n), "taxMinor");
  } catch (error) {
    if (error instanceof MoneyInputError) {
      return err(domainError(REASON.moneyNotInteger, error.message));
    }
    throw error;
  }
  return ok({
    netMinor,
    taxMinor,
    grossMinor: addMinor(netMinor, taxMinor),
    taxRateBps,
  });
}

export function verifyInvoiceTotals(
  netMinor: number,
  taxMinor: number,
  grossMinor: number,
  taxRateBps?: number,
): Result<InvoiceTotals, DomainError> {
  const net = requireMinor(netMinor, "netMinor");
  const tax = requireMinor(taxMinor, "taxMinor");
  const gross = requireMinor(grossMinor, "grossMinor");
  if (!net.ok) {
    return net;
  }
  if (!tax.ok) {
    return tax;
  }
  if (!gross.ok) {
    return gross;
  }
  if (taxRateBps !== undefined && (!Number.isSafeInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10_000)) {
    return err(domainError(REASON.rateNotPositive, "税率必须是 0 到 10000 的万分比整数。见 ARCHITECTURE.md 第 9.1 节。"));
  }
  if (addMinor(netMinor, taxMinor) !== grossMinor) {
    return err(
      domainError(
        REASON.invoiceTotalsMismatch,
        "不含税加税额不等于价税合计，已拒绝静默通过。见 PRD.md AC-05 与 ARCHITECTURE.md 第 9.1 节。",
      ),
    );
  }
  if (taxRateBps === undefined) {
    return ok({ netMinor, taxMinor, grossMinor });
  }
  return ok({ netMinor, taxMinor, grossMinor, taxRateBps });
}
