import type { CurrencyCode, GroupKind } from "@flowbook/core";

export function personalAccountSeed(
  mode: "bank" | "valuation",
  baseCurrency: CurrencyCode,
  preset?: { readonly code: string; readonly name: string; readonly currency: CurrencyCode; readonly groupKind: GroupKind },
) {
  return {
    name: preset?.name ?? "", currency: preset?.currency ?? baseCurrency,
    groupKind: mode === "valuation" ? "valuation" as const : preset?.groupKind ?? "liquid" as const,
    presetCode: preset?.code ?? null, last4: "", opening: "", net: true,
  };
}
