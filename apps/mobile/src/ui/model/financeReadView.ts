export interface FinanceReadView {
  readonly title: string;
  readonly source: string;
  readonly facts: readonly string[];
  readonly rows: readonly {
    readonly id: string;
    readonly label: string;
    readonly parts: readonly string[];
    readonly detail?: "account" | "entry";
  }[];
  readonly page: number;
  readonly pageCount: number;
}

export type FinanceDetailHandler = (kind: "account" | "entry", id: string) => void;

export interface PostingReceipt {
  readonly entryId: string;
  readonly amountMinor: number;
  readonly currency: "CNY";
  readonly direction: "income" | "expense" | "repayment";
  readonly txDate: string;
  readonly replayed: boolean;
  readonly status: "posted" | "voided";
}
