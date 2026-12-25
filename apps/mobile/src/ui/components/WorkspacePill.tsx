import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import { calendarPaint } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, radius, typeRole, type WorkspaceKind } from "../tokens/tokens";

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
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      onPress={props.onPress}
      style={[styles.pill, { backgroundColor: theme.wash }]}
    >
      <Text style={[styles.name, { color: theme.ink }]}>{props.name}</Text>
      <ChevronDown color={theme.inkMuted} size={14} strokeWidth={ICON_STROKE} />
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
    paddingHorizontal: 12,
    paddingVertical: 6,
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
