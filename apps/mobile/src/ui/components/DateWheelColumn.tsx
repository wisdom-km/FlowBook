import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { tabularNums } from "../tokens/tokens";

export const WHEEL_ROW_HEIGHT = 44;

interface DateWheelColumnProps {
  readonly values: readonly string[];
  readonly value: string;
  readonly visible?: boolean;
  readonly onSelect: (value: string) => void;
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) {
    return 0;
  }
  return Math.min(count - 1, Math.max(0, index));
}

export function DateWheelColumn(props: DateWheelColumnProps) {
  const theme = useAppTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const selectedIndex = clampIndex(props.values.indexOf(props.value), props.values.length);
  const [center, setCenter] = useState(selectedIndex);
  useEffect(() => {
    setCenter(selectedIndex);
    const frame = requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: selectedIndex * WHEEL_ROW_HEIGHT, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [props.value, props.visible, selectedIndex]);
  const settle = (offsetY: number): void => {
    const index = clampIndex(Math.round(offsetY / WHEEL_ROW_HEIGHT), props.values.length);
    setCenter(index);
    const next = props.values[index];
    if (next !== undefined) {
      props.onSelect(next);
    }
  };
  const onEndDrag = (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
    if (Math.abs(event.nativeEvent.velocity?.y ?? 0) < 0.05) {
      settle(event.nativeEvent.contentOffset.y);
    }
  };
  return (
    <View style={styles.frame}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        snapToInterval={WHEEL_ROW_HEIGHT}
        decelerationRate="fast"
        contentContainerStyle={styles.pad}
        scrollEventThrottle={16}
        onScroll={(event) => setCenter(clampIndex(Math.round(event.nativeEvent.contentOffset.y / WHEEL_ROW_HEIGHT), props.values.length))}
        onMomentumScrollEnd={(event) => settle(event.nativeEvent.contentOffset.y)}
        onScrollEndDrag={onEndDrag}
      >
        {props.values.map((item, index) => {
          const selected = index === center;
          return (
            <Pressable
              key={item}
              accessibilityRole="button"
              onPress={() => {
                scrollRef.current?.scrollTo({ y: index * WHEEL_ROW_HEIGHT, animated: true });
                setCenter(index);
                props.onSelect(item);
              }}
              style={styles.row}
            >
              <Text style={[selected ? styles.selected : styles.idle, { color: selected ? theme.ink : theme.inkSubtle }]}>{item}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View pointerEvents="none" style={[styles.line, { top: WHEEL_ROW_HEIGHT, backgroundColor: theme.border }]} />
      <View pointerEvents="none" style={[styles.line, { top: WHEEL_ROW_HEIGHT * 2, backgroundColor: theme.border }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { height: WHEEL_ROW_HEIGHT * 3, overflow: "hidden" },
  pad: { paddingVertical: WHEEL_ROW_HEIGHT },
  row: { alignItems: "center", height: WHEEL_ROW_HEIGHT, justifyContent: "center" },
  selected: { fontSize: 17, fontVariant: tabularNums, fontWeight: "700" },
  idle: { fontSize: 15, fontVariant: tabularNums, fontWeight: "400" },
  line: { height: 1, left: 0, position: "absolute", right: 0 },
});
