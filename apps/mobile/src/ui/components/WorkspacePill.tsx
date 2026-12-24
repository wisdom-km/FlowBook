import { Pressable, StyleSheet, Text, View } from "react-native";
import { calendarPaint } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, typeRole, type WorkspaceKind } from "../tokens/tokens";

interface WorkspacePillProps {
  readonly kind: WorkspaceKind;
  readonly name: string;
  readonly onPress: () => void;
}

export function WorkspacePill(props: WorkspacePillProps) {
  const theme = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`切换账本 ${props.name}`}
      onPress={props.onPress}
      style={[styles.pill, { backgroundColor: theme.wash, minHeight: MIN_TOUCH_TARGET }]}
    >
      <Text style={[styles.name, { color: theme.ink }]}>{props.name}</Text>
      {props.kind === "company" ? (
        <View style={[styles.gold, { backgroundColor: calendarPaint.companyGoldBg }]}>
          <Text style={[styles.goldText, { color: calendarPaint.companyGoldInk }]}>公司</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignItems: "center",
    borderRadius: radius.pill,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
  },
  name: {
    fontWeight: typeRole.emphasis,
  },
  gold: {
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  goldText: {
    fontSize: 11,
    fontWeight: typeRole.emphasis,
  },
});
