import { Pressable, Text } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";

interface ChoiceChipProps {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly equalWidth?: boolean;
}

export function ChoiceChip(props: ChoiceChipProps) {
  const theme = useAppTheme();
  const on = props.selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={props.onPress}
      style={{
        backgroundColor: on ? theme.primary : theme.card,
        borderColor: on ? theme.primary : theme.border,
        borderRadius: radius.pill,
        borderWidth: 1,
        justifyContent: "center",
        minHeight: MIN_TOUCH_TARGET,
        paddingHorizontal: props.equalWidth ? 5 : 14,
        ...(props.equalWidth ? { flex: 1, minWidth: MIN_TOUCH_TARGET } : {}),
      }}
    >
      <Text style={{ color: on ? theme.onPrimary : theme.ink, fontWeight: typeRole.emphasis, textAlign: "center" }}>{props.label}</Text>
    </Pressable>
  );
}
