import type { CurrencyCode } from "../../domain/money";
import type { DomainError, Result } from "../../domain/result";

export interface FxRateQuery {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly baseCurrency: CurrencyCode;
  readonly quoteCurrency: CurrencyCode;
  readonly rateDate: string;
  readonly requireDateEvidence?: boolean;
}

export interface FxRateQuote {
  readonly baseCurrency: CurrencyCode;
  readonly quoteCurrency: CurrencyCode;
  readonly rateDate: string;
  readonly rateE6: number;
  readonly isFallback: boolean;
  readonly source: string;
}

export interface FxRatePort {
  getRate(query: FxRateQuery): Promise<Result<FxRateQuote, DomainError>>;
}
