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
