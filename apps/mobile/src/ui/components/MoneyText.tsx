import { StyleSheet, Text } from "react-native";
import type { CurrencyCode } from "@flowbook/core";
import { color, moneyFontFamily, moneyLabel, tabularNums, typeRole } from "../tokens/tokens";

type MoneySize = "hero" | "section" | "body";

interface MoneyTextProps {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly hidden: boolean;
  readonly toneColor?: string;
  readonly size?: MoneySize;
}

const FONT_SIZE: Readonly<Record<MoneySize, number>> = { hero: 32, section: 20, body: 16 };

export function MoneyText(props: MoneyTextProps) {
  const size = props.size ?? "body";
  return (
    <Text
      style={[
        styles.money,
        { color: props.toneColor ?? color.ink, fontFamily: moneyFontFamily(), fontSize: FONT_SIZE[size], textAlign: size === "hero" ? "center" : "right" },
      ]}
    >
      {moneyLabel(props.amountMinor, props.currency, props.hidden)}
    </Text>
  );
}

const styles = StyleSheet.create({
  money: {
    fontVariant: tabularNums,
    fontWeight: typeRole.emphasis,
  },
});
