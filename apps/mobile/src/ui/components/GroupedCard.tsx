import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { MIN_TOUCH_TARGET, color, radius } from "../tokens/tokens";

export function GroupedCard(props: { readonly children: ReactNode }) {
  return <View style={styles.card}>{props.children}</View>;
}

interface ListRowProps {
  readonly children: ReactNode;
  readonly onPress?: () => void;
  readonly last?: boolean;
}

export function ListRow(props: ListRowProps) {
  const row = <View style={[styles.row, props.last ? null : styles.divider]}>{props.children}</View>;
  if (!props.onPress) {
    return row;
  }
  return (
    <Pressable accessibilityRole="button" onPress={props.onPress} style={styles.hit}>
      {row}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.surface,
    borderColor: color.border,
    borderRadius: radius.card,
    borderWidth: 1,
    overflow: "hidden",
  },
  hit: {
    minHeight: MIN_TOUCH_TARGET,
  },
  row: {
    justifyContent: "center",
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  divider: {
    borderBottomColor: color.border,
    borderBottomWidth: 1,
  },
});
