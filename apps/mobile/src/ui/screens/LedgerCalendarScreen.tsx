import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { CalendarGrid } from "../components/CalendarGrid";
import { ChoiceChip } from "../components/ChoiceChip";
import { SemanticBadge } from "../components/SemanticBadge";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";
import { LedgerStreamScreen } from "./LedgerStreamScreen";

interface LedgerCalendarScreenProps {
  readonly controller: AppController;
  readonly onChange: () => void;
  readonly reloadKey: number;
  readonly onOpenEntry: (entryId: string) => void;
  readonly onOpenExport: () => void;
}

export function LedgerCalendarScreen(props: LedgerCalendarScreenProps) {
  const theme = useAppTheme();
  const [mode, setMode] = useState<"detail" | "calendar">("calendar");
  const model = props.controller.calendar();
  if (!model.ok) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <Text style={[styles.title, { color: theme.ink }]}>月历没有打开</Text>
        <Text selectable style={styles.warn}>{`${model.message} ${model.requestId}`}</Text>
      </View>
    );
  }
  const month = `${model.year}年${String(model.month).padStart(2, "0")}月`;
  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <View style={styles.top}>
        <View style={styles.side} />
        <Text style={[styles.title, { color: theme.ink }]}>{month}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="回今天" onPress={() => { props.controller.jumpToday(); props.onChange(); }} style={[styles.today, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={{ color: theme.ink, fontWeight: typeRole.emphasis }}>回今天</Text>
        </Pressable>
      </View>
      <View style={styles.segment}>
        <ChoiceChip label="明细" selected={mode === "detail"} onPress={() => setMode("detail")} />
        <ChoiceChip label="日历" selected={mode === "calendar"} onPress={() => setMode("calendar")} />
      </View>
      {mode === "detail" ? (
        <LedgerStreamScreen controller={props.controller} reloadKey={props.reloadKey} onOpenEntry={props.onOpenEntry} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.filters}>
            {model.filters.map((filter) => (
              <ChoiceChip
                key={filter.id}
                label={filter.label}
                selected={filter.selected}
                onPress={() => {
                  props.controller.setCalendarFilter(filter.id);
                  props.onChange();
                }}
              />
            ))}
          </View>
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.monthNav}>
              <Pressable accessibilityRole="button" accessibilityLabel="上一月" onPress={() => { props.controller.shiftMonth(-1); props.onChange(); }} style={styles.hit}>
                <Text style={{ color: theme.ink, fontWeight: typeRole.emphasis }}>上一月</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="下一月" onPress={() => { props.controller.shiftMonth(1); props.onChange(); }} style={styles.hit}>
                <Text style={{ color: theme.ink, fontWeight: typeRole.emphasis }}>下一月</Text>
              </Pressable>
            </View>
            <CalendarGrid
              cells={model.cells}
              selectedDate={model.selectedDate}
              onSelect={(date) => {
                props.controller.selectDate(date);
                props.onChange();
              }}
            />
            <View style={styles.legendRow}>
              <View style={styles.legend}>
                <SemanticBadge tone="danger" label="逾期" dot />
                <SemanticBadge tone="warning" label="临期" dot />
                <SemanticBadge tone="info" label="计划" dot />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="导出日历" onPress={props.onOpenExport} style={styles.hit}>
                <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>导出日历 ›</Text>
              </Pressable>
            </View>
          </View>
          <View style={[styles.dayCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.dayTitle, { color: theme.ink }]}>{model.dayTitle}</Text>
            {model.dayEmpty !== null ? <Text style={{ color: theme.inkMuted }}>{model.dayEmpty}</Text> : null}
            {model.dayItems.map((item) => (
              <Text key={`${item.title}-${item.amountLabel ?? ""}`} style={[styles.item, { color: theme.ink }]}>
                {item.amountLabel === null ? item.title : `${item.title}  ${item.amountLabel}`}
              </Text>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12 },
  side: { width: 72 },
  title: { fontSize: 18, fontWeight: typeRole.emphasis },
  today: { borderRadius: radius.pill, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  segment: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { borderRadius: radius.card, borderWidth: 1, marginTop: 12, padding: 8 },
  monthNav: { flexDirection: "row", justifyContent: "space-between" },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  legendRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  legend: { flexDirection: "row", gap: 8 },
  dayCard: { borderRadius: radius.card, borderWidth: 1, marginTop: 12, padding: 12 },
  dayTitle: { fontWeight: typeRole.emphasis },
  item: { marginTop: 6 },
  warn: { color: color.danger, marginTop: 8 },
});
