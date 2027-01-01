import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Search } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { CurrencyCode } from "@flowbook/core";
import type { EntryBadge, StreamFilter, StreamModel, StreamRowModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { formatDisplayMoney, formatNumberOnly, formatSignedNumber } from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, radius, tabularNums, typeRole } from "../tokens/tokens";

const FILTERS: readonly { id: StreamFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "expense", label: "支出" },
  { id: "income", label: "收入" },
  { id: "transfer", label: "转账" },
  { id: "lending_refund", label: "借贷与退款" },
];

const BADGE: Readonly<Record<EntryBadge, { tone: "danger" | "info" | "warning"; label: string }>> = {
  void: { tone: "danger", label: "已冲销" },
  refund: { tone: "info", label: "退款" },
  advance: { tone: "warning", label: "垫付" },
};

interface LedgerStreamScreenProps {
  readonly controller: AppController;
  readonly reloadKey: number;
  readonly onOpenEntry: (entryId: string) => void;
}

function daySum(expenseMinor: number, incomeMinor: number, currency: CurrencyCode, hidden: boolean): string {
  if (hidden) {
    return "**** / ****";
  }
  const expense = expenseMinor > 0 ? formatSignedNumber(expenseMinor, currency, false, "expense") : formatNumberOnly(expenseMinor, currency, false);
  const income = incomeMinor > 0 ? formatSignedNumber(incomeMinor, currency, false, "income") : formatNumberOnly(incomeMinor, currency, false);
  return `${expense} / ${income}`;
}

function amountColor(row: StreamRowModel, ink: string): string {
  if (row.flowSign === "expense") {
    return color.danger;
  }
  if (row.flowSign === "income") {
    return color.success;
  }
  return ink;
}

export function LedgerStreamScreen(props: LedgerStreamScreenProps) {
  const theme = useAppTheme();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StreamFilter>("all");
  const [model, setModel] = useState<StreamModel | ScreenFailure | null>(null);
  useEffect(() => {
    setModel(props.controller.searchLedger(query, filter));
  }, [props.controller, props.reloadKey, query, filter]);
  if (model === null) {
    return <ScreenNotice title="正在读取流水" />;
  }
  if (!model.ok) {
    return <ScreenNotice title="流水没有打开" detail={model.message} requestId={model.requestId} />;
  }
  const hidden = props.controller.privacyHidden();
  const base = props.controller.currentWorkspace()?.baseCurrency ?? "CNY";
  return (
    <ScrollView style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}>
      <View style={[styles.search, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Search color={theme.inkSubtle} size={16} strokeWidth={ICON_STROKE} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="搜索描述"
          placeholderTextColor={theme.inkSubtle}
          style={[styles.searchInput, { color: theme.ink }]}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
        {FILTERS.map((item) => {
          const on = filter === item.id;
          return (
            <Pressable key={item.id} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8 }} onPress={() => setFilter(item.id)} style={[styles.chip, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
              <Text style={{ color: on ? theme.onPrimary : theme.ink, fontSize: 13, fontWeight: typeRole.emphasis }}>{item.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {model.days.length === 0 ? <ScreenNotice title="还没有符合条件的流水" detail="换个关键词，或改成「全部」。" /> : null}
      {model.days.map((day) => (
        <View key={day.date} style={styles.day}>
          <GroupedCard>
            <View style={styles.dayHead}>
              <Text style={[styles.dayTitle, { color: theme.ink }]}>{day.date}</Text>
              <Text style={[styles.daySum, { color: theme.inkMuted }]}>{daySum(day.expenseMinor, day.incomeMinor, base, hidden)}</Text>
            </View>
            <View style={[styles.hairline, { backgroundColor: theme.border }]} />
            {day.rows.map((row, index) => (
              <ListRow key={row.entryId} last={index === day.rows.length - 1} onPress={() => props.onOpenEntry(row.entryId)}>
                <View style={styles.row}>
                  <BankBadge bankPresetCode={row.bankPresetCode} />
                  <View style={styles.rowText}>
                    <Text numberOfLines={1} style={[styles.name, { color: theme.ink }]}>{row.description}</Text>
                    <Text numberOfLines={1} style={{ color: theme.inkMuted }}>{row.crossCurrency ? `${row.accountName} · 锁汇 ${row.rateLabel}` : `${row.accountName} · ${row.kindLabel}`}</Text>
                    {row.badge !== null ? <SemanticBadge tone={BADGE[row.badge].tone} label={BADGE[row.badge].label} /> : null}
                  </View>
                  <View style={styles.amountCol}>
                    <MoneyText amountMinor={row.amountMinor} currency={row.currency} hidden={hidden} sign={row.flowSign} toneColor={amountColor(row, theme.ink)} />
                    {row.pricing && <Text style={[styles.approx, { color: theme.inkMuted }]}>
                      { `原价 ${formatDisplayMoney(row.pricing.originalMinor, row.pricing.originalCurrency, hidden)} · ${row.pricing.estimated ? "估算" : "实扣"}` }
                    </Text>}
                    {row.crossCurrency ? <Text style={[styles.approx, { color: theme.inkMuted }]}>{`≈ ${formatDisplayMoney(row.baseMinor, row.baseCurrency, hidden, row.flowSign)}`}</Text> : null}
                  </View>
                </View>
              </ListRow>
            ))}
          </GroupedCard>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: 24, paddingHorizontal: 12 },
  search: { alignItems: "center", borderRadius: radius.pill, borderWidth: 1, flexDirection: "row", marginBottom: 8, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  searchInput: { flex: 1, minHeight: MIN_TOUCH_TARGET, paddingLeft: 8 },
  pills: { gap: 8, paddingBottom: 8 },
  chip: { borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  day: { marginTop: 12 },
  dayHead: { flexWrap: "wrap", alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 10 },
  dayTitle: { fontWeight: typeRole.emphasis },
  daySum: { fontVariant: tabularNums },
  hairline: { height: 1 },
  row: { flexWrap: "wrap", alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flexBasis: 108, flexGrow: 1, gap: 4 },
  amountCol: { maxWidth: "100%", marginLeft: "auto", alignItems: "flex-end" },
  approx: { fontVariant: tabularNums, textAlign: "right" },
  name: { fontWeight: typeRole.emphasis },
});
