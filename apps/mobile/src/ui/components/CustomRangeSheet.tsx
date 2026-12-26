import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { daysInMonth, monthRangeSelection, tryNormalizeCustomRange } from "@flowbook/core";
import { FlowBottomSheet } from "./FlowBottomSheet";
import { SegmentedControl } from "./SegmentedControl";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, typeRole } from "../tokens/tokens";

type Pane = "month" | "day";
type End = "start" | "end";

interface CustomRangeSheetProps {
  readonly visible: boolean;
  readonly startDate: string;
  readonly endDate: string;
  readonly monthLabel?: string;
  readonly dayLabel?: string;
  readonly onClose: () => void;
  readonly onApply: (startDate: string, endDate: string) => void;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parts(value: string): { readonly year: number; readonly month: number; readonly day: number } {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return {
    year: Number.isFinite(year) ? year : 2026,
    month: month >= 1 && month <= 12 ? month : 1,
    day: day >= 1 ? day : 1,
  };
}

function iso(year: number, month: number, day: number): string {
  const last = daysInMonth(year, month);
  const safe = Math.min(Math.max(day, 1), last);
  return `${year}-${pad(month)}-${pad(safe)}`;
}

function monthStamp(value: string, end: End): string {
  const item = parts(value);
  const day = end === "start" ? 1 : daysInMonth(item.year, item.month);
  return iso(item.year, item.month, day);
}

function wholeMonths(startDate: string, endDate: string): boolean {
  const start = parts(startDate);
  const end = parts(endDate);
  return start.day === 1 && end.day === daysInMonth(end.year, end.month);
}

export function CustomRangeSheet(props: CustomRangeSheetProps) {
  const theme = useAppTheme();
  const monthLabel = props.monthLabel ?? "按月区间";
  const dayLabel = props.dayLabel ?? "精确日期";
  const [pane, setPane] = useState<Pane>("month");
  const [focus, setFocus] = useState<End>("start");
  const [start, setStart] = useState(props.startDate);
  const [end, setEnd] = useState(props.endDate);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!props.visible) {
      return;
    }
    setStart(props.startDate);
    setEnd(props.endDate);
    setFocus("start");
    setInvalid(false);
    setPane(wholeMonths(props.startDate, props.endDate) ? "month" : "day");
  }, [props.visible, props.startDate, props.endDate]);
  const focused = focus === "start" ? start : end;
  const view = parts(focused);
  const assign = (which: End, next: string): void => {
    if (which === "start") {
      setStart(next);
      return;
    }
    setEnd(next);
  };
  const shiftYear = (delta: number): void => {
    assign(focus, pane === "month" ? monthStamp(iso(view.year + delta, view.month, view.day), focus) : iso(view.year + delta, view.month, view.day));
  };
  const shiftMonth = (delta: number): void => {
    const index = view.year * 12 + (view.month - 1) + delta;
    const monthIndex = ((index % 12) + 12) % 12;
    assign(focus, iso(Math.floor(index / 12), monthIndex + 1, view.day));
  };
  const choosePane = (next: Pane): void => {
    if (next === "month") {
      setStart((value) => monthStamp(value, "start"));
      setEnd((value) => monthStamp(value, "end"));
    }
    setPane(next);
  };
  const apply = (): void => {
    if (pane === "month") {
      const startParts = parts(start);
      const endParts = parts(end);
      const range = monthRangeSelection(startParts.year, startParts.month, endParts.year, endParts.month);
      if (range.startDate === undefined || range.endDate === undefined) {
        setInvalid(true);
        return;
      }
      setInvalid(false);
      props.onApply(range.startDate, range.endDate);
      props.onClose();
      return;
    }
    const range = tryNormalizeCustomRange(start, end);
    if (range === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    props.onApply(range.startDate, range.endDate);
    props.onClose();
  };
  const startKey = parts(start).year * 12 + parts(start).month;
  const endKey = parts(end).year * 12 + parts(end).month;
  const low = Math.min(startKey, endKey);
  const high = Math.max(startKey, endKey);
  const lowDate = start < end ? start : end;
  const highDate = start < end ? end : start;
  const slotTitle = pane === "month"
    ? { start: "开始年月", end: "结束年月" }
    : { start: "开始日期", end: "结束日期" };
  const slotValue = (value: string): string => {
    const item = parts(value);
    return pane === "month" ? `${item.year}年${item.month}月` : value;
  };
  return (
    <FlowBottomSheet visible={props.visible} onClose={props.onClose}>
      <ScrollView style={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <SegmentedControl
        options={[{ id: "month" as const, label: monthLabel }, { id: "day" as const, label: dayLabel }]}
        value={pane}
        onChange={choosePane}
        itemMinHeight={MIN_TOUCH_TARGET}
      />
      <View style={styles.slots}>
        {(["start", "end"] as const).map((which) => {
          const on = focus === which;
          return (
            <Pressable
              key={which}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => setFocus(which)}
              style={[styles.slot, { backgroundColor: on ? theme.wash : theme.canvas, borderColor: on ? theme.primary : theme.border }]}
            >
              <Text style={{ color: theme.inkMuted }}>{slotTitle[which]}</Text>
              <Text style={{ color: theme.ink, fontWeight: typeRole.emphasis }}>{slotValue(which === "start" ? start : end)}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.step}>
        <Pressable accessibilityRole="button" accessibilityLabel="上一年" onPress={() => shiftYear(-1)} style={styles.hit}>
          <Text style={[styles.mark, { color: theme.primary }]}>‹</Text>
        </Pressable>
        <Text style={[styles.stepLabel, { color: theme.ink }]}>{`${view.year}年`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="下一年" onPress={() => shiftYear(1)} style={styles.hit}>
          <Text style={[styles.mark, { color: theme.primary }]}>›</Text>
        </Pressable>
      </View>
      {pane === "day" ? (
        <View style={styles.step}>
          <Pressable accessibilityRole="button" accessibilityLabel="上一月" onPress={() => shiftMonth(-1)} style={styles.hit}>
            <Text style={[styles.mark, { color: theme.primary }]}>‹</Text>
          </Pressable>
          <Text style={[styles.stepLabel, { color: theme.ink }]}>{`${view.month}月`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下一月" onPress={() => shiftMonth(1)} style={styles.hit}>
            <Text style={[styles.mark, { color: theme.primary }]}>›</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.grid}>
        {pane === "month"
          ? Array.from({ length: 12 }, (_, index) => index + 1).map((month) => {
            const key = view.year * 12 + month;
            const endpoint = key === startKey || key === endKey;
            const inside = key > low && key < high;
            return (
              <Pressable
                key={month}
                accessibilityRole="button"
                accessibilityLabel={`${view.year}年${month}月`}
                onPress={() => assign(focus, monthStamp(iso(view.year, month, 1), focus))}
                style={[styles.cell, { backgroundColor: endpoint ? theme.primary : inside ? theme.wash : "transparent" }]}
              >
                <Text style={{ color: endpoint ? theme.onPrimary : theme.ink }}>{`${month}月`}</Text>
              </Pressable>
            );
          })
          : Array.from({ length: daysInMonth(view.year, view.month) }, (_, index) => index + 1).map((day) => {
            const date = iso(view.year, view.month, day);
            const endpoint = date === start || date === end;
            const inside = date > lowDate && date < highDate;
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={date}
                onPress={() => assign(focus, date)}
                style={[styles.cell, { backgroundColor: endpoint ? theme.primary : inside ? theme.wash : "transparent" }]}
              >
                <Text style={{ color: endpoint ? theme.onPrimary : theme.ink }}>{day}</Text>
              </Pressable>
            );
          })}
      </View>
      {invalid ? <Text style={[styles.invalid, { color: theme.ink }]}>日期范围无效，请重新选择</Text> : null}
      <Pressable accessibilityRole="button" onPress={apply} style={[styles.apply, { backgroundColor: theme.primary }]}>
        <Text style={{ color: theme.onPrimary, fontWeight: typeRole.emphasis }}>应用该区间</Text>
      </Pressable>
      </ScrollView>
    </FlowBottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { maxHeight: 520 },
  slots: { flexDirection: "row", gap: 8, marginTop: 12 },
  slot: { borderRadius: 12, borderWidth: 1, flex: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  step: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  hit: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  mark: { fontSize: 22, fontWeight: "700" },
  stepLabel: { fontSize: 16, fontWeight: "700" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  cell: { alignItems: "center", borderRadius: 10, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  invalid: { marginTop: 8 },
  apply: { alignItems: "center", borderRadius: 14, marginTop: 16, minHeight: MIN_TOUCH_TARGET, justifyContent: "center" },
});
