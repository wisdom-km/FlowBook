import { Pressable, StyleSheet, Text } from "react-native";
import { BUTTON_MIN_HEIGHT, color, radius, typeRole, workspaceTheme, type WorkspaceKind } from "../tokens/tokens";

interface ButtonProps {
  readonly label: string;
  readonly kind: WorkspaceKind;
  readonly onPress: () => void;
  readonly disabled?: boolean;
}

export function PrimaryButton(props: ButtonProps) {
  if (props.label.trim().length === 0) {
    return null;
  }
  const theme = workspaceTheme(props.kind);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled === true}
      onPress={props.onPress}
      style={[styles.primary, { backgroundColor: theme.primary, opacity: props.disabled === true ? 0.45 : 1 }]}
    >
      <Text style={styles.primaryLabel}>{props.label}</Text>
    </Pressable>
  );
}

export function SecondaryButton(props: ButtonProps) {
  if (props.label.trim().length === 0) {
    return null;
  }
  const theme = workspaceTheme(props.kind);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled === true}
      onPress={props.onPress}
      style={[styles.secondary, { borderColor: theme.primary, opacity: props.disabled === true ? 0.45 : 1 }]}
    >
      <Text style={[styles.secondaryLabel, { color: theme.ink }]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  primary: {
    alignItems: "center",
    borderRadius: radius.button,
    justifyContent: "center",
    minHeight: BUTTON_MIN_HEIGHT,
    paddingHorizontal: 18,
  },
  primaryLabel: {
    color: color.surface,
    fontWeight: typeRole.emphasis,
  },
  secondary: {
    alignItems: "center",
    backgroundColor: color.surface,
    borderRadius: radius.button,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: BUTTON_MIN_HEIGHT,
    paddingHorizontal: 18,
  },
  secondaryLabel: {
    fontWeight: typeRole.emphasis,
  },
});
