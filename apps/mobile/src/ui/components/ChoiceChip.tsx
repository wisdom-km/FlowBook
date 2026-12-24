import { Pressable, Text } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";

interface ChoiceChipProps {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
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
        paddingHorizontal: 14,
      }}
    >
      <Text style={{ color: on ? theme.onPrimary : theme.ink, fontWeight: typeRole.emphasis, textAlign: "center" }}>{props.label}</Text>
    </Pressable>
  );
}
