import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FinanceDetailHandler, FinanceReadView } from "../model/financeReadView";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, tabularNums } from "../tokens/tokens";

export function FinanceReadPanel({ receipt, onDetail }: {
  readonly receipt: FinanceReadView;
  readonly onDetail?: FinanceDetailHandler;
}) {
  const theme = useAppTheme();
  return (
    <View style={[styles.panel, { borderColor: theme.border }]}>
      <Text selectable accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>{receipt.title}</Text>
      <Text selectable style={{ color: theme.inkMuted }}>{receipt.source}</Text>
      {receipt.facts.map(fact => <Text selectable key={fact} style={[styles.amount, { color: theme.ink }]}>{fact}</Text>)}
      {receipt.rows.map(({ id, label, parts, detail }) => {
        const content = <>
          <Text selectable style={{ color: theme.ink, fontWeight: "700" }}>{label}</Text>
          <Text selectable style={[styles.amount, { color: theme.inkMuted }]}>{parts.join(" · ")}</Text>
        </>;
        return detail && onDetail ? (
          <Pressable key={id} accessibilityRole="button" onPress={() => onDetail(detail, id)}
            style={[styles.row, { borderColor: theme.border }]}>{content}</Pressable>
        ) : <View key={id} style={[styles.row, { borderColor: theme.border }]}>{content}</View>;
      })}
      {receipt.rows.length === 0 ? <Text selectable style={{ color: theme.inkMuted }}>没有匹配的记录</Text> : null}
      {receipt.pageCount > 1 ? (
        <Text selectable style={{ color: theme.inkMuted }}>第 {receipt.page} / {receipt.pageCount} 页</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 6 },
  title: { fontSize: 16, fontWeight: "700" },
  amount: { fontVariant: tabularNums },
  row: { minHeight: MIN_TOUCH_TARGET, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8, gap: 4 },
});
