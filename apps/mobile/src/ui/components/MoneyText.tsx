import { StyleSheet, Text } from "react-native";
import type { CurrencyCode } from "@flowbook/core";
import { moneyLabel, tabularNums, typeRole } from "../tokens/tokens";

interface MoneyTextProps {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly hidden: boolean;
}

export function MoneyText(props: MoneyTextProps) {
  return <Text style={styles.money}>{moneyLabel(props.amountMinor, props.currency, props.hidden)}</Text>;
}

const styles = StyleSheet.create({
  money: {
    fontVariant: tabularNums,
    fontWeight: typeRole.emphasis,
    textAlign: "right",
  },
});
