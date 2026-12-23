import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  MIN_TOUCH_TARGET,
  color,
  radius,
  semanticTone,
  typeRole,
  type SemanticTone,
} from "../tokens/tokens";
import type { CalendarCellModel } from "../model/core5Models";

interface CalendarGridProps {
  readonly cells: readonly CalendarCellModel[];
  readonly onSelect: (date: string) => void;
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"] as const;

function toneOf(tone: CalendarCellModel["tone"]): SemanticTone | null {
  if (tone === "danger" || tone === "warning" || tone === "info") {
    return tone;
  }
  return null;
}

export function CalendarGrid(props: CalendarGridProps) {
  const rows: CalendarCellModel[][] = [];
  for (let index = 0; index < props.cells.length; index += 7) {
    rows.push(props.cells.slice(index, index + 7));
  }
  return (
    <View>
      <View style={styles.week}>
        {WEEKDAYS.map((label) => (
          <Text key={label} style={styles.weekday}>
            {label}
          </Text>
        ))}
      </View>
      {rows.map((row, rowIndex) => (
        <View key={row[0]?.date ?? String(rowIndex)} style={styles.week}>
          {row.map((cell) => {
            const tone = toneOf(cell.tone);
            const paint = tone === null ? null : semanticTone(tone);
            return (
              <Pressable
                key={cell.date}
                accessibilityRole="button"
                accessibilityLabel={cell.date}
                onPress={() => props.onSelect(cell.date)}
                style={styles.hit}
              >
                <View
                  style={[
                    styles.day,
                    cell.marked || cell.isToday
                      ? {
                          backgroundColor: paint?.wash ?? color.personalWash,
                          borderRadius: radius.calendarDay,
                        }
                      : { borderRadius: radius.calendarDay },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      { color: cell.inMonth ? (paint?.ink ?? color.ink) : color.inkSubtle },
                      cell.marked || cell.isToday ? styles.emphasis : null,
                    ]}
                  >
                    {cell.day}
                  </Text>
                  {cell.marked && paint ? <View style={[styles.dot, { backgroundColor: paint.ink }]} /> : null}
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
  weekday: {
    color: color.inkMuted,
    flex: 1,
    fontSize: 12,
    textAlign: "center",
  },
  hit: {
    alignItems: "center",
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
  },
  day: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
    width: 36,
  },
  dayText: {
    fontSize: 14,
  },
  emphasis: {
    fontWeight: typeRole.emphasis,
  },
  dot: {
    borderRadius: radius.calendarDay,
    height: 4,
    marginTop: 2,
    width: 4,
  },
});
