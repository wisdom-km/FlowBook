import { Switch } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";

interface FlowSwitchProps {
  readonly value: boolean;
  readonly onValueChange: (value: boolean) => void;
  readonly accessibilityLabel?: string;
}

export function FlowSwitch(props: FlowSwitchProps) {
  const theme = useAppTheme();
  return (
    <Switch
      accessibilityLabel={props.accessibilityLabel}
      value={props.value}
      onValueChange={props.onValueChange}
      trackColor={{ false: theme.border, true: theme.primary }}
      thumbColor={theme.onPrimary}
      ios_backgroundColor={theme.border}
    />
  );
}
