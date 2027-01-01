import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";

export function ScreenTopBar(props: { readonly backgroundColor?: string; readonly left?: ReactNode; readonly title: ReactNode; readonly right?: ReactNode }) {
  const theme = useAppTheme();
  const title = typeof props.title === "string" ? (
    <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>{props.title}</Text>
  ) : (
    props.title
  );
  return (
    <View style={[styles.bar, { backgroundColor: theme.chrome ?? props.backgroundColor }]}>
      <View style={styles.left}>{props.left}</View>
      <View style={styles.center}>{title}</View>
      <View style={styles.right}>{props.right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: "center",
    flexDirection: "row",
    height: 48,
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  left: { alignItems: "flex-start", justifyContent: "center", width: 76 },
  right: { alignItems: "flex-end", justifyContent: "center", width: 76 },
  center: { alignItems: "center", flex: 1, justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "700", textAlign: "center" },
});
