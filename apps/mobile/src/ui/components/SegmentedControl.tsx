import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";

interface SegmentedOption<T extends string> {
  readonly id: T;
  readonly label: string;
}

interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentedOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly variant?: "pill" | "card";
  readonly itemMinHeight?: number;
}

export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const theme = useAppTheme();
  const round = props.variant === "card" ? 12 : radius.pill;
  return (
    <View style={[styles.bar, { backgroundColor: theme.surfaceSubtle, borderColor: theme.border, borderRadius: round }]}>
      {props.options.map((option) => {
        const on = option.id === props.value;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => props.onChange(option.id)}
            style={[styles.item, { backgroundColor: on ? theme.primary : "transparent", borderRadius: round, minHeight: props.itemMinHeight ?? MIN_TOUCH_TARGET }]}
          >
            <Text style={{ color: on ? theme.onPrimary : theme.inkMuted, fontSize: 13, fontWeight: typeRole.emphasis }}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderWidth: 1,
    flexDirection: "row",
    padding: 3,
  },
  item: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    minHeight: MIN_TOUCH_TARGET,
  },
});
