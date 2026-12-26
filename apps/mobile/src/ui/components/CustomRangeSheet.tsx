import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { daysInMonth, monthRangeSelection, quickRangeSelection, tryNormalizeCustomRange, type QuickRangePreset } from "@flowbook/core";
import { RotateCcw, X } from "lucide-react-native";
import { DateWheelColumn } from "./DateWheelColumn";
import { FlowBottomSheet } from "./FlowBottomSheet";
import { useAppTheme } from "../tokens/ThemeContext";
import { BUTTON_MIN_HEIGHT, MIN_TOUCH_TARGET, tabularNums, typeRole } from "../tokens/tokens";

type Pane = "month" | "day";
type End = "start" | "end";
type Part = "year" | "month" | "day";

interface CustomRangeSheetProps {
  readonly visible: boolean;
  readonly startDate: string;
  readonly endDate: string;
  readonly today?: string;
  readonly onClose: () => void;
  readonly onApply: (startDate: string, endDate: string) => void;
}

const PRESETS: readonly { readonly id: QuickRangePreset; readonly label: string }[] = [
  { id: "1m", label: "近一月" },
  { id: "3m", label: "近三月" },
  { id: "6m", label: "近半年" },
  { id: "1y", label: "近一年" },
];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parts(value: string): { readonly year: number; readonly month: number; readonly day: number } {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return {
    year: Number.isFinite(year) && year > 0 ? year : 2026,
    month: month >= 1 && month <= 12 ? month : 1,
    day: day >= 1 ? day : 1,
  };
}

function iso(year: number, month: number, day: number): string {
  const last = daysInMonth(year, month);
  return `${year}-${pad(month)}-${pad(Math.min(Math.max(day, 1), last))}`;
}

function monthStamp(value: string, end: End): string {
  const item = parts(value);
  return iso(item.year, item.month, end === "start" ? 1 : daysInMonth(item.year, item.month));
}

function wholeMonths(startDate: string, endDate: string): boolean {
  const start = parts(startDate);
  const end = parts(endDate);
  return start.day === 1 && end.day === daysInMonth(end.year, end.month);
}

export function CustomRangeSheet(props: CustomRangeSheetProps) {
  const theme = useAppTheme();
  const today = props.today ?? props.endDate;
  const presetRanges = PRESETS.map((item) => ({ ...item, range: quickRangeSelection(today, item.id) }));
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
  const view = parts(focus === "start" ? start : end);
  const baseYear = parts(today).year;
  const years = Array.from({ length: 12 }, (_, index) => String(baseYear - 8 + index));
  const months = Array.from({ length: 12 }, (_, index) => pad(index + 1));
  const dayCount = daysInMonth(view.year, view.month);
  const days = Array.from({ length: dayCount }, (_, index) => pad(index + 1));
  const assign = (which: End, next: string): void => {
    if (which === "start") {
      setStart(next);
      return;
    }
    setEnd(next);
  };
  const choosePane = (next: Pane): void => {
    if (next === "month") {
      setStart((value) => monthStamp(value, "start"));
      setEnd((value) => monthStamp(value, "end"));
    }
    setPane(next);
    setInvalid(false);
  };
  const spin = (part: Part, raw: string): void => {
    const nextYear = part === "year" ? Number(raw) : view.year;
    const nextMonth = part === "month" ? Number(raw) : view.month;
    const nextDay = part === "day" ? Number(raw) : view.day;
    assign(focus, pane === "month" ? monthStamp(iso(nextYear, nextMonth, 1), focus) : iso(nextYear, nextMonth, nextDay));
    setInvalid(false);
  };
  const applyPreset = (preset: QuickRangePreset): void => {
    const range = presetRanges.find((item) => item.id === preset)?.range;
    if (range?.startDate === undefined || range.endDate === undefined) {
      setInvalid(true);
      return;
    }
    setStart(range.startDate);
    setEnd(range.endDate);
    setInvalid(false);
  };
  const reset = (): void => {
    const anchor = parts(today);
    if (pane === "month") {
      const range = monthRangeSelection(anchor.year, anchor.month, anchor.year, anchor.month);
      setStart(range.startDate ?? iso(anchor.year, anchor.month, 1));
      setEnd(range.endDate ?? iso(anchor.year, anchor.month, daysInMonth(anchor.year, anchor.month)));
    } else {
      const day = iso(anchor.year, anchor.month, anchor.day);
      setStart(day);
      setEnd(day);
    }
    setFocus("start");
    setInvalid(false);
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
  const slotText = (value: string): string => {
    const item = parts(value);
    return pane === "month" ? `${item.year}-${pad(item.month)}` : iso(item.year, item.month, item.day);
  };
  const slot = (which: End) => {
    const on = focus === which;
    return (
      <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setFocus(which)} style={[styles.slot, { borderBottomColor: on ? theme.primary : theme.border, borderBottomWidth: on ? 2 : 1 }]}>
        <Text style={{ color: on ? theme.primary : theme.ink, fontVariant: tabularNums, fontWeight: on ? typeRole.emphasis : "400" }}>{slotText(which === "start" ? start : end)}</Text>
      </Pressable>
    );
  };
  const column = (label: string, values: readonly string[], value: string, part: Part) => (
    <View key={label} style={styles.wheelCol}>
      <Text style={[styles.wheelLabel, { color: theme.inkMuted }]}>{label}</Text>
      <DateWheelColumn values={values} value={value} visible={props.visible} onSelect={(next) => spin(part, next)} />
    </View>
  );
  return (
    <FlowBottomSheet visible={props.visible} onClose={props.onClose}>
      <ScrollView style={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        <View style={styles.nav}>
          <View style={styles.tabs}>
            {(["month", "day"] as const).map((id) => {
              const on = pane === id;
              return (
                <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => choosePane(id)} style={styles.tab}>
                  <Text style={{ color: on ? theme.primary : theme.inkMuted, fontWeight: on ? typeRole.emphasis : "400" }}>{id === "month" ? "月份选择" : "自定义时间"}</Text>
                  <View style={[styles.indicator, { backgroundColor: on ? theme.primary : "transparent" }]} />
                </Pressable>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭" onPress={props.onClose} style={styles.iconHit}>
            <X size={20} color={theme.inkMuted} />
          </Pressable>
        </View>
        <View style={[styles.hairline, { backgroundColor: theme.border }]} />
        {pane === "day" ? (
          <View style={styles.quick}>
            <Text style={[styles.quickTitle, { color: theme.inkMuted }]}>快捷区间</Text>
            <View style={styles.chips}>
              {presetRanges.map((item) => {
                const on = item.range.startDate === start && item.range.endDate === end;
                return (
                  <Pressable key={item.id} accessibilityRole="button" hitSlop={{ top: 4, bottom: 4 }} onPress={() => applyPreset(item.id)} style={[styles.chip, { backgroundColor: on ? theme.wash : theme.canvas, borderColor: on ? theme.primary : theme.border }]}>
                    <Text style={{ color: on ? theme.primary : theme.ink, fontWeight: on ? typeRole.emphasis : "400" }}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
        <View style={styles.titleRow}>
          <Text style={{ color: theme.ink, fontWeight: typeRole.emphasis }}>{pane === "month" ? "月份区间" : "自定义"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="重置" onPress={reset} style={styles.iconHit}>
            <RotateCcw size={17} color={theme.inkMuted} />
          </Pressable>
        </View>
        <View style={styles.slots}>
          {slot("start")}
          <Text style={[styles.until, { color: theme.inkMuted }]}>至</Text>
          {slot("end")}
        </View>
        <Text style={[styles.hint, { color: theme.inkMuted }]}>支持跨月与跨年查询，点上方时间切换起止日期</Text>
        <View style={styles.wheels}>
          {column("年", years, String(view.year), "year")}
          {column("月", months, pad(view.month), "month")}
          {pane === "day" ? column("日", days, pad(Math.min(view.day, dayCount)), "day") : null}
        </View>
        {invalid ? <Text style={[styles.invalid, { color: theme.ink }]}>日期范围无效，请重新选择</Text> : null}
        <Pressable accessibilityRole="button" onPress={apply} style={[styles.apply, { backgroundColor: theme.primary }]}>
          <Text style={[styles.applyText, { color: theme.onPrimary }]}>确定</Text>
        </Pressable>
      </ScrollView>
    </FlowBottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { maxHeight: 560 },
  nav: { alignItems: "center", flexDirection: "row" },
  tabs: { flex: 1, flexDirection: "row", gap: 8 },
  tab: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 4 },
  indicator: { borderRadius: 2, height: 2.5, marginTop: 4, width: 28 },
  iconHit: { alignItems: "center", height: MIN_TOUCH_TARGET, justifyContent: "center", width: MIN_TOUCH_TARGET },
  hairline: { height: StyleSheet.hairlineWidth },
  quick: { marginTop: 10 },
  quickTitle: { fontSize: 13 },
  chips: { flexDirection: "row", gap: 8, marginTop: 8 },
  chip: { alignItems: "center", borderRadius: 8, borderWidth: 1, flex: 1, justifyContent: "center", minHeight: 36 },
  titleRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  slots: { alignItems: "center", flexDirection: "row", gap: 8 },
  slot: { alignItems: "center", flex: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  until: { fontSize: 13 },
  hint: { fontSize: 12, marginTop: 8, textAlign: "center" },
  wheels: { flexDirection: "row", marginTop: 4 },
  wheelCol: { flex: 1 },
  wheelLabel: { fontSize: 12, textAlign: "center" },
  invalid: { marginTop: 8 },
  apply: { alignItems: "center", borderRadius: 14, justifyContent: "center", marginTop: 12, minHeight: BUTTON_MIN_HEIGHT },
  applyText: { fontWeight: typeRole.emphasis },
});
