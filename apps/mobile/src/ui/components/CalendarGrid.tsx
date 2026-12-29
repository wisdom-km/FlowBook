import { personalCalendarKinds } from "../tokens/personalCalendarPaint";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { calendarPaint } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";
import type { CalendarCellModel } from "../model/core5Models";

interface CalendarGridProps {
  readonly cells: readonly CalendarCellModel[];
  readonly selectedDate: string;
  readonly onSelect: (date: string) => void;
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"] as const;

function paintOf(tone: CalendarCellModel["tone"]): { wash: string; ink: string } | null {
  if (tone === "danger") {
    return { wash: calendarPaint.overdueWash, ink: calendarPaint.overdueInk };
  }
  if (tone === "warning") {
    return { wash: calendarPaint.dueWash, ink: calendarPaint.dueInk };
  }
  if (tone === "info") {
    return { wash: calendarPaint.planWash, ink: calendarPaint.planInk };
  }
  return null;
}

export function CalendarGrid(props: CalendarGridProps) {
  const theme = useAppTheme();
  const rows: CalendarCellModel[][] = [];
  for (let index = 0; index < props.cells.length; index += 7) {
    rows.push(props.cells.slice(index, index + 7));
  }
  return (
    <View>
      <View style={styles.week}>
        {WEEKDAYS.map((label) => (
          <View key={label} style={styles.weekdayCell}>
            <Text style={[styles.weekday, { color: theme.inkMuted }]}>{label}</Text>
          </View>
        ))}
      </View>
      {rows.map((row, rowIndex) => (
        <View key={row[0]?.date ?? String(rowIndex)} style={styles.week}>
          {row.map((cell) => {
            const paint = paintOf(cell.tone);
            const selected = cell.date === props.selectedDate;
            return (
              <Pressable
                key={cell.date}
                accessibilityRole="button"
                accessibilityLabel={cell.categories?.length ? `${cell.date}，${cell.categories.map(kind => personalCalendarKinds[kind].label).join("、")}${cell.tone === "danger" ? "，逾期" : ""}` : cell.date}
                accessibilityState={{ selected }}
                onPress={() => props.onSelect(cell.date)}
                style={styles.hit}
              >
                <View
                  style={[
                    styles.day,
                    { borderRadius: radius.calendarDay },
                    paint !== null && !cell.isToday ? { backgroundColor: paint.wash } : null,
                    cell.isToday ? { backgroundColor: cell.categories ? theme.wash : theme.primary } : null,
                    cell.categories
                      ? { borderWidth: 2, borderColor: selected ? theme.primary : "transparent", overflow: "hidden" }
                      : selected ? { borderColor: theme.primary, borderWidth: 1.5 } : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      { color: cell.isToday ? (cell.categories ? theme.ink : theme.onPrimary) : cell.inMonth ? (paint?.ink ?? theme.ink) : theme.inkSubtle },
                      cell.marked || cell.isToday ? styles.emphasis : null,
                    ]}
                  >
                    {cell.day}
                  </Text>
                  {cell.categories?.length ? <View style={styles.dots}>
                    {cell.categories.map(category => <View key={category} style={[styles.dot, { backgroundColor: personalCalendarKinds[category].ink }]} />)}
                  </View> : null}
                  {!cell.categories && cell.marked && paint && !cell.isToday ? <View style={[styles.dot, { backgroundColor: paint.ink }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  week: {
    flexDirection: "row",
  },
  weekdayCell: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 6 },
  weekday: { fontSize: 12, textAlign: "center" },
  hit: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  day: { alignItems: "center", justifyContent: "center", height: 36, width: 36 },
  dayText: {
    fontSize: 14,
  },
  emphasis: {
    fontWeight: typeRole.emphasis,
  },
  dots: { flexDirection: "row", gap: 2, minHeight: 6 },
  dot: {
    borderRadius: radius.calendarDay,
    height: 4,
    marginTop: 2,
    width: 4,
  },
});
