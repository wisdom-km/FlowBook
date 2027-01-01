import { StyleSheet, Text } from "react-native";
import type { CurrencyCode } from "@flowbook/core";
import {
  formatDisplayMoney,
  formatSignedNumber,
  moneyTextAlign,
  moneyTextFontSize,
  type MoneyAlign,
  type MoneySign,
  type MoneySize,
} from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { moneyFontFamily, tabularNums, typeRole } from "../tokens/tokens";

interface MoneyTextProps {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly hidden: boolean;
  readonly toneColor?: string;
  readonly size?: MoneySize;
  readonly showCurrency?: boolean;
  readonly sign?: MoneySign;
  readonly align?: MoneyAlign;
}

export function MoneyText(props: MoneyTextProps) {
  const theme = useAppTheme();
  const size = props.size ?? "body";
  const label = props.showCurrency === false
    ? formatSignedNumber(props.amountMinor, props.currency, props.hidden, props.sign)
    : formatDisplayMoney(props.amountMinor, props.currency, props.hidden, props.sign);
  return (
    <Text
      numberOfLines={size === "hero" || size === "metric" ? 1 : undefined}
      adjustsFontSizeToFit minimumFontScale={size === "hero" ? 0.32 : 0.55}
      accessibilityLabel={label}
      style={[
        styles.money,
        {
          color: props.toneColor ?? theme.ink,
          fontFamily: moneyFontFamily(),
          fontSize: moneyTextFontSize(size),
          textAlign: moneyTextAlign(size, props.align),
        },
      ]}
    >
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  money: {
    maxWidth: "100%", flexShrink: 1,
    fontVariant: tabularNums,
    fontWeight: typeRole.emphasis,
  },
});
