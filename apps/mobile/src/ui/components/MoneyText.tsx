import { StyleSheet, Text } from "react-native";
import type { CurrencyCode } from "@flowbook/core";
import { formatDisplayMoney, formatNumberOnly, type MoneySign } from "../tokens/moneyFormat";
import { color, moneyFontFamily, tabularNums, typeRole } from "../tokens/tokens";

type MoneySize = "hero" | "section" | "body";

interface MoneyTextProps {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly hidden: boolean;
  readonly toneColor?: string;
  readonly size?: MoneySize;
  readonly showCurrency?: boolean;
  readonly sign?: MoneySign;
}

const FONT_SIZE: Readonly<Record<MoneySize, number>> = { hero: 32, section: 20, body: 16 };

function signedNumber(amountMinor: number, currency: MoneyTextProps["currency"], hidden: boolean, sign?: MoneySign): string {
  const body = formatNumberOnly(amountMinor, currency, hidden);
  if (hidden || sign === "neutral" || sign === undefined) {
    return body;
  }
  return sign === "expense" ? `-${body}` : `+${body}`;
}

export function MoneyText(props: MoneyTextProps) {
  const size = props.size ?? "body";
  const label = props.showCurrency === false
    ? signedNumber(props.amountMinor, props.currency, props.hidden, props.sign)
    : formatDisplayMoney(props.amountMinor, props.currency, props.hidden, props.sign);
  return (
    <Text
      style={[
        styles.money,
        { color: props.toneColor ?? color.ink, fontFamily: moneyFontFamily(), fontSize: FONT_SIZE[size], textAlign: size === "hero" ? "center" : "right" },
      ]}
    >
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  money: {
    fontVariant: tabularNums,
    fontWeight: typeRole.emphasis,
  },
});
