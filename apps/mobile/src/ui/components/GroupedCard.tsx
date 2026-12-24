import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius } from "../tokens/tokens";

export function GroupedCard(props: { readonly children: ReactNode }) {
  const theme = useAppTheme();
  return <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>{props.children}</View>;
}

interface ListRowProps {
  readonly children: ReactNode;
  readonly onPress?: () => void;
  readonly last?: boolean;
}

export function ListRow(props: ListRowProps) {
  const theme = useAppTheme();
  const row = <View style={[styles.row, props.last ? null : [styles.divider, { borderBottomColor: theme.border }]]}>{props.children}</View>;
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
    borderBottomWidth: 1,
  },
});
