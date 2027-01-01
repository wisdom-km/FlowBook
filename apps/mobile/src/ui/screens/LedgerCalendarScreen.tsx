import { personalCalendarKinds } from "../tokens/personalCalendarPaint";
import { calendarCategories, groupCalendarItems, personalCalendarFilterColumns, personalCalendarFilterGap, type PersonalCalendarKind, type PersonalCalendarSelection } from "../model/personalCalendar";
import type { ReminderEdit } from "../../composition/reminders";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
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
  const { width, fontScale } = useWindowDimensions();
  const [mode, setMode] = useState<"detail" | "calendar">("calendar");
  const personal = props.controller.currentWorkspace()?.type === "personal";
  const [personalFilter, setPersonalFilter] = useState<PersonalCalendarSelection>("all");
  const model = props.controller.calendar(personal);
  if (!model.ok) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <Text style={[styles.title, { color: theme.ink }]}>月历没有打开</Text>
        <Text selectable style={styles.warn}>{`${model.message} ${model.requestId}`}</Text>
      </View>
    );
  }
  const months = new Set(model.cells.map(cell => cell.date.slice(0, 7)));
  months.add(model.selectedDate.slice(0, 7));
  const reminders = [...months].flatMap(month => props.controller.localReminders(month));
  const filteredReminders = personal ? groupCalendarItems(reminders, personalFilter).items : reminders;
  const visibleReminders = filteredReminders.filter(item => item.date === model.selectedDate);
  const visibleItems = personal ? groupCalendarItems(model.dayItems.map(item => ({
    ...item, category: item.category ?? "other",
  })), personalFilter).items : model.dayItems;
  const filters = personal ? (["all", "reminder", "subscription", "repayment", "loan", "other"] as const)
    .map(id => ({ id, label: id === "all" ? "全部" : personalCalendarKinds[id].label, selected: personalFilter === id })) : model.filters;
  const columns = personalCalendarFilterColumns(width - 2 * calendarPadding, fontScale);
  const filterRows = personal && columns === 3 ? [filters.slice(0, 3), filters.slice(3)] : [filters];
  const reminderDates = new Set(reminders.map(item => item.date));
  const reminderKindsByDate = new Map<string, PersonalCalendarKind[]>();
  for (const reminder of filteredReminders) {
    const kinds = reminderKindsByDate.get(reminder.date) ?? [];
    kinds.push(reminder.category);
    reminderKindsByDate.set(reminder.date, kinds);
  }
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
          <View style={styles.filterRows}>
            {filterRows.map(row => (
              <View key={row[0]?.id} style={personal ? styles.personalFilters : styles.filters}>
                {row.map((filter) => (
                  <ChoiceChip
                    key={filter.id}
                    label={filter.label}
                    selected={filter.selected}
                    equalWidth={personal}
                    onPress={() => {
                      if (personal) setPersonalFilter(filter.id as PersonalCalendarSelection);
                      else props.controller.setCalendarFilter(filter.id);
                      props.onChange();
                    }}
                  />
                ))}
              </View>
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
              cells={model.cells.map(cell => {
                if (!personal) return reminderDates.has(cell.date) ? { ...cell, marked: true, tone: cell.tone ?? "info" } : cell;
                const items = cell.items.map(item => ({ ...item, category: item.category ?? "other" }));
                const visible = groupCalendarItems(items, personalFilter);
                const categories = calendarCategories(reminderKindsByDate.get(cell.date) ?? [], visible.categories);
                return { ...cell, categories, marked: categories.length > 0, tone: visible.items.some(item => item.overdue) ? "danger" : null };
              })}
              selectedDate={model.selectedDate}
              onSelect={(date) => {
                props.controller.selectDate(date);
                props.onChange();
              }}
            />
            <View style={[styles.legendLine, { backgroundColor: theme.border }]} />
            <View style={styles.legendRow}>
              <View style={styles.legend}>
                {personal && Object.values(personalCalendarKinds).map(kind =>
                  <Text key={kind.label} style={{ color: kind.ink }}>● {kind.label}</Text>)}
                <View style={styles.statusPair}>
                  <SemanticBadge tone="warning" label="临期" dot />
                  <SemanticBadge tone="danger" label="逾期" dot />
                </View>
                {!personal && <SemanticBadge tone="info" label="计划" dot />}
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
            {visibleReminders.map(item => (
              <View key={item.id} style={{ flexDirection: "row", alignItems: "center" }}>
              <Pressable accessibilityRole="button" onPress={() => props.onOpenReminder(item)} style={[styles.hit, { flex: 1 }]}>
                <Text style={{ color: theme.ink, textDecorationLine: item.state === "dismissed" ? "line-through" : "none" }}>
                  {personal && <Text style={{ color: personalCalendarKinds[item.category].ink }}>{personalCalendarKinds[item.category].label} · </Text>}
                  {`${item.time} · ${item.title}`}
                </Text>
                <Text style={{ color: theme.inkMuted }}>{({ planned: "计划提醒", attempted: "已请求系统通知", blocked: "到点时通知不可用", dismissed: "✓ 已知晓 / 已停止" })[item.state]}</Text>
              </Pressable>
              {personal && (item.state === "attempted" || item.state === "blocked") &&
                <Pressable style={styles.hit} onPress={async () => {
                  const result = await props.controller.acknowledgeReminder(item);
                  if (!result.ok) Alert.alert("提醒未更新", result.message);
                  props.onChange();
                }}><Text style={{ color: theme.primary }}>✓ 已知晓</Text></Pressable>}
              </View>
            ))}
            {visibleReminders.length === 0 && visibleItems.length === 0 ? <Text style={{ color: theme.inkMuted }}>这一天没有待办</Text> : null}
            {visibleItems.map((item) => (
              <Text key={`${item.title}-${item.amountLabel ?? ""}`} style={[styles.item, { color: theme.ink }]}>
                {personal && item.category ? <Text style={{ color: personalCalendarKinds[item.category].ink }}>{personalCalendarKinds[item.category].label} · </Text> : null}
                {item.overdue ? "逾期 · " : item.dueSoon ? "临期 · " : ""}
                {item.amountLabel === null ? item.title : `${item.title}  ${item.amountLabel}`}
              </Text>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const calendarPadding = 12;
const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: calendarPadding },
  title: { fontSize: 20, fontWeight: typeRole.emphasis },
  today: { alignItems: "center", borderRadius: radius.pill, height: 32, justifyContent: "center", paddingHorizontal: 10 },
  todaySlot: { height: 32, width: 76 },
  segment: { alignSelf: "center", marginVertical: 8, width: 196 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filterRows: { gap: personalCalendarFilterGap },
  personalFilters: { flexDirection: "row", gap: personalCalendarFilterGap },
  card: { borderRadius: radius.card, borderWidth: 1, marginTop: 12, padding: 8 },
  monthNav: { flexDirection: "row", justifyContent: "space-between" },
  nav: { alignItems: "center", flexDirection: "row", gap: 2, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  legendLine: { height: 1, marginVertical: 8 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  legendRow: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  statusPair: { flexDirection: "row", gap: 6 },
  legend: { flexDirection: "row", flexWrap: "wrap", flexShrink: 1, gap: 6 },
  dayCard: { borderRadius: radius.card, borderWidth: 1, marginTop: 12, padding: 12 },
  dayTitle: { fontWeight: typeRole.emphasis },
  item: { marginTop: 6 },
  warn: { color: color.danger, marginTop: 8 },
});
