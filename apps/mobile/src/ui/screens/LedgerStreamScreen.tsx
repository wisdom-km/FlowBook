import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { EntryBadge, StreamFilter, StreamModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { MIN_TOUCH_TARGET, color, moneyLabel, radius, typeRole, workspaceTheme } from "../tokens/tokens";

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

export function LedgerStreamScreen(props: LedgerStreamScreenProps) {
  const theme = workspaceTheme(props.controller.currentWorkspace()?.type ?? "personal");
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="搜索描述"
        placeholderTextColor={color.inkSubtle}
        style={styles.search}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
        {FILTERS.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            onPress={() => setFilter(item.id)}
            style={[styles.pill, filter === item.id ? { backgroundColor: theme.wash } : null]}
          >
            <Text style={[styles.pillText, { color: filter === item.id ? theme.ink : color.inkMuted }]}>{item.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {model.days.length === 0 ? <ScreenNotice title="还没有符合条件的流水" detail="换个关键词，或改成「全部」。" /> : null}
      {model.days.map((day) => (
        <View key={day.date} style={styles.day}>
          <Text style={styles.dayTitle}>{day.date}</Text>
          <GroupedCard>
            {day.rows.map((row, index) => (
              <ListRow key={row.entryId} last={index === day.rows.length - 1} onPress={() => props.onOpenEntry(row.entryId)}>
                <View style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={styles.name}>{row.description}</Text>
                    <Text style={styles.muted}>{`${row.kindLabel} · 汇率 ${row.rateLabel}`}</Text>
                    {row.currency !== row.baseCurrency ? (
                      <Text style={styles.muted}>{`折合 ${moneyLabel(row.baseMinor, row.baseCurrency, hidden)}`}</Text>
                    ) : null}
                    {row.badge !== null ? <SemanticBadge tone={BADGE[row.badge].tone} label={BADGE[row.badge].label} /> : null}
                  </View>
                  <MoneyText amountMinor={row.amountMinor} currency={row.currency} hidden={hidden} />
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
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { paddingBottom: 24 },
  search: {
    borderColor: color.border,
    borderRadius: radius.pill,
    borderWidth: 1,
    color: color.ink,
    marginBottom: 8,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
  },
  pills: { gap: 8, paddingBottom: 8 },
  pill: { borderRadius: radius.pill, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  pillText: { fontWeight: typeRole.emphasis },
  day: { marginTop: 12 },
  dayTitle: { color: color.ink, fontWeight: typeRole.emphasis, marginBottom: 8 },
  row: { alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flex: 1, gap: 4 },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
});
