import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { ChoiceChip } from "../components/ChoiceChip";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { EntryBadge, StreamFilter, StreamModel, StreamRowModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, tabularNums, typeRole } from "../tokens/tokens";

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
  return (
    <ScrollView style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="搜索描述"
        placeholderTextColor={theme.inkSubtle}
        style={[styles.search, { backgroundColor: theme.card, borderColor: theme.border, color: theme.ink }]}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
        {FILTERS.map((item) => (
          <ChoiceChip key={item.id} label={item.label} selected={filter === item.id} onPress={() => setFilter(item.id)} />
        ))}
      </ScrollView>
      {model.days.length === 0 ? <ScreenNotice title="还没有符合条件的流水" detail="换个关键词，或改成「全部」。" /> : null}
      {model.days.map((day) => (
        <View key={day.date} style={styles.day}>
          <Text style={[styles.dayTitle, { color: theme.ink }]}>{day.date}</Text>
          <GroupedCard>
            {day.rows.map((row, index) => (
              <ListRow key={row.entryId} last={index === day.rows.length - 1} onPress={() => props.onOpenEntry(row.entryId)}>
                <View style={styles.row}>
                  <BankBadge bankPresetCode={row.bankPresetCode} />
                  <View style={styles.rowText}>
                    <Text style={[styles.name, { color: theme.ink }]}>{row.description}</Text>
                    <Text style={{ color: theme.inkMuted }}>{row.crossCurrency ? `${row.accountName} · 锁汇 ${row.rateLabel}` : `${row.accountName} · ${row.kindLabel}`}</Text>
                    {row.crossCurrency ? <Text style={{ color: theme.inkMuted, fontVariant: tabularNums }}>{`≈ ${formatDisplayMoney(row.baseMinor, row.baseCurrency, hidden, row.flowSign)}`}</Text> : null}
                    {row.badge !== null ? <SemanticBadge tone={BADGE[row.badge].tone} label={BADGE[row.badge].label} /> : null}
                  </View>
                  <MoneyText amountMinor={row.amountMinor} currency={row.currency} hidden={hidden} sign={row.flowSign} toneColor={amountColor(row, theme.ink)} />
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
  search: { borderRadius: radius.pill, borderWidth: 1, marginBottom: 8, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 14 },
  pills: { gap: 8, paddingBottom: 8 },
  day: { marginTop: 12 },
  dayTitle: { fontWeight: typeRole.emphasis, marginBottom: 8 },
  row: { alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flex: 1, gap: 4 },
  name: { fontWeight: typeRole.emphasis },
});
