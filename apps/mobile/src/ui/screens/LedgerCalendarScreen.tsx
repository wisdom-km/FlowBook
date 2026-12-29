import type { ReminderEdit } from "../../composition/reminders";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { CalendarGrid } from "../components/CalendarGrid";
import { ChoiceChip } from "../components/ChoiceChip";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { SegmentedControl } from "../components/SegmentedControl";
import { SemanticBadge } from "../components/SemanticBadge";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";
import { LedgerStreamScreen } from "./LedgerStreamScreen";

interface LedgerCalendarScreenProps {
  readonly controller: AppController;
  readonly onChange: () => void;
  readonly reloadKey: number;
  readonly onOpenEntry: (entryId: string) => void;
  readonly onOpenReminder: (reminder: ReminderEdit) => void;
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
  const reminders = props.controller.localReminders(`${model.year}-${String(model.month).padStart(2, "0")}`);
  const dayReminders = reminders.filter(item => item.date === model.selectedDate);
  const reminderDates = new Set(reminders.map(item => item.date));
  const month = `${model.year}年${String(model.month).padStart(2, "0")}月`;
  const selected = model.cells.find((cell) => cell.date === model.selectedDate);
  const parts = model.selectedDate.split("-");
  const dayHeading = `${Number(parts[1])}月${Number(parts[2])}日 · ${selected?.isToday ? "今日记录" : "当日记录"}`;
  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScreenTopBar backgroundColor={theme.card}
        title={month}
        right={mode === "calendar" ? (
          <Pressable accessibilityRole="button" accessibilityLabel="回今天" hitSlop={{ top: 6, bottom: 6 }} onPress={() => { props.controller.jumpToday(); props.onChange(); }} style={[styles.today, { backgroundColor: theme.wash }]}>
            <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>回今天</Text>
          </Pressable>
        ) : (
          <View style={styles.todaySlot} />
        )}
      />
      <View style={styles.segment}>
        <SegmentedControl
          options={[{ id: "detail", label: "明细" }, { id: "calendar", label: "日历" }]}
          value={mode}
          onChange={setMode}
        />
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
              <Pressable accessibilityRole="button" accessibilityLabel="上一月" onPress={() => { props.controller.shiftMonth(-1); props.onChange(); }} style={styles.nav}>
                <ChevronLeft color={theme.primary} size={16} strokeWidth={ICON_STROKE} />
                <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>上一月</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="下一月" onPress={() => { props.controller.shiftMonth(1); props.onChange(); }} style={styles.nav}>
                <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>下一月</Text>
                <ChevronRight color={theme.primary} size={16} strokeWidth={ICON_STROKE} />
              </Pressable>
            </View>
            <CalendarGrid
              cells={model.cells.map(cell => reminderDates.has(cell.date)
                ? { ...cell, marked: true, tone: cell.tone ?? "info" } : cell)}
              selectedDate={model.selectedDate}
              onSelect={(date) => {
                props.controller.selectDate(date);
                props.onChange();
              }}
            />
            <View style={[styles.legendLine, { backgroundColor: theme.border }]} />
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
            <Text style={[styles.dayTitle, { color: theme.ink }]}>{dayHeading}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="新增提醒" style={styles.hit} onPress={() => {
              const reminder = props.controller.blankReminder(model.selectedDate);
              if (reminder) props.onOpenReminder(reminder);
            }}>
              <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>新增提醒</Text>
            </Pressable>
            {dayReminders.map(item => (
              <Pressable key={item.id} accessibilityRole="button" onPress={() => props.onOpenReminder(item)} style={styles.hit}>
                <Text style={{ color: theme.ink }}>{`${item.time} · ${item.title}`}</Text>
                <Text style={{ color: theme.inkMuted }}>{({ planned: "计划提醒", attempted: "已请求系统通知", blocked: "到点时通知不可用", dismissed: "已停止" })[item.state]}</Text>
              </Pressable>
            ))}
            {dayReminders.length === 0 && model.dayEmpty !== null ? <Text style={{ color: theme.inkMuted }}>{model.dayEmpty}</Text> : null}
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
  title: { fontSize: 20, fontWeight: typeRole.emphasis },
  today: { alignItems: "center", borderRadius: radius.pill, height: 32, justifyContent: "center", paddingHorizontal: 10 },
  todaySlot: { height: 32, width: 76 },
  segment: { alignSelf: "center", marginVertical: 8, width: 196 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { borderRadius: radius.card, borderWidth: 1, marginTop: 12, padding: 8 },
  monthNav: { flexDirection: "row", justifyContent: "space-between" },
  nav: { alignItems: "center", flexDirection: "row", gap: 2, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  legendLine: { height: 1, marginVertical: 8 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  legendRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  legend: { flexDirection: "row", gap: 8 },
  dayCard: { borderRadius: radius.card, borderWidth: 1, marginTop: 12, padding: 12 },
  dayTitle: { fontWeight: typeRole.emphasis },
  item: { marginTop: 6 },
  warn: { color: color.danger, marginTop: 8 },
});
