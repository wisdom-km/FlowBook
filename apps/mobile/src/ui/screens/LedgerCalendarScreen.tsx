import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { CalendarGrid } from "../components/CalendarGrid";
import { SemanticBadge } from "../components/SemanticBadge";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme } from "../tokens/tokens";

interface LedgerCalendarScreenProps {
  readonly controller: AppController;
  readonly onChange: () => void;
}

export function LedgerCalendarScreen(props: LedgerCalendarScreenProps) {
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  const theme = workspaceTheme(kind);
  const [mode, setMode] = useState<"detail" | "calendar">("calendar");
  const [exportNote, setExportNote] = useState<string | null>(null);
  const model = props.controller.calendar();
  if (!model.ok) {
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>月历没有打开</Text>
        <Text selectable style={styles.warn}>{`${model.message} ${model.requestId}`}</Text>
      </View>
    );
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="上个月" onPress={() => { props.controller.shiftMonth(-1); props.onChange(); }} style={styles.hit}>
          <Text style={{ color: theme.primary }}>上月</Text>
        </Pressable>
        <Text style={styles.title}>{`${model.year}年${model.month}月`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="下个月" onPress={() => { props.controller.shiftMonth(1); props.onChange(); }} style={styles.hit}>
          <Text style={{ color: theme.primary }}>下月</Text>
        </Pressable>
      </View>
      <View style={styles.segment}>
        <Pressable onPress={() => setMode("detail")} style={[styles.segmentItem, mode === "detail" ? { backgroundColor: theme.wash } : null]}>
          <Text style={styles.segmentText}>明细</Text>
        </Pressable>
        <Pressable onPress={() => setMode("calendar")} style={[styles.segmentItem, mode === "calendar" ? { backgroundColor: theme.wash } : null]}>
          <Text style={styles.segmentText}>日历</Text>
        </Pressable>
      </View>
      <View style={styles.filters}>
        {model.filters.map((filter) => (
          <Pressable
            key={filter.id}
            accessibilityRole="button"
            onPress={() => {
              props.controller.setCalendarFilter(filter.id);
              props.onChange();
            }}
            style={[styles.filter, filter.selected ? { backgroundColor: theme.wash } : null]}
          >
            <Text style={[styles.filterText, { color: filter.selected ? theme.ink : color.inkMuted }]}>{filter.label}</Text>
          </Pressable>
        ))}
      </View>
      {mode === "calendar" ? (
        <View style={styles.card}>
          <CalendarGrid
            cells={model.cells}
            onSelect={(date) => {
              props.controller.selectDate(date);
              props.onChange();
            }}
          />
          <View style={styles.legend}>
            <SemanticBadge tone="danger" label="逾期" dot />
            <SemanticBadge tone="warning" label="临期" dot />
            <SemanticBadge tone="info" label="计划" dot />
          </View>
          <Pressable accessibilityRole="button" onPress={() => setExportNote("导出日历抽屉将在 Phase 4B 接入（15 屏）")} style={styles.hit}>
            <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>导出日历</Text>
          </Pressable>
          {exportNote !== null ? <Text style={styles.note}>{exportNote}</Text> : null}
        </View>
      ) : (
        <Text style={styles.note}>明细列表与月历共用这一组筛选。逐笔明细页将在 Phase 4B 接入。</Text>
      )}
      <Text style={styles.dayTitle}>{model.dayTitle}</Text>
      {model.dayEmpty !== null ? <Text style={styles.note}>{model.dayEmpty}</Text> : null}
      {model.dayItems.map((item) => (
        <Text key={`${item.title}-${item.amountLabel ?? ""}`} style={styles.item}>
          {item.amountLabel === null ? item.title : `${item.title}  ${item.amountLabel}`}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { padding: 16 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  title: { color: color.ink, fontSize: 18, fontWeight: typeRole.emphasis },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  segment: { backgroundColor: color.surface, borderRadius: radius.pill, flexDirection: "row", marginVertical: 8, padding: 4 },
  segmentItem: { borderRadius: radius.pill, flex: 1, minHeight: MIN_TOUCH_TARGET, justifyContent: "center" },
  segmentText: { color: color.ink, fontWeight: typeRole.emphasis, textAlign: "center" },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filter: { borderRadius: radius.pill, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  filterText: { fontWeight: typeRole.emphasis },
  card: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, marginTop: 8, padding: 8 },
  legend: { flexDirection: "row", gap: 8, marginTop: 8 },
  note: { color: color.inkMuted, marginTop: 8 },
  dayTitle: { color: color.ink, fontWeight: typeRole.emphasis, marginTop: 16 },
  item: { color: color.ink, marginTop: 6 },
  warn: { color: color.danger, marginTop: 8 },
});
