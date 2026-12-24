import { StyleSheet, Text, TextInput, View } from "react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius } from "../tokens/tokens";

interface FlowTextFieldProps {
  readonly label?: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly placeholder?: string;
  readonly secure?: boolean;
  readonly multiline?: boolean;
  readonly keyboardType?: "default" | "decimal-pad" | "number-pad";
}

export function FlowTextField(props: FlowTextFieldProps) {
  const theme = useAppTheme();
  return (
    <View>
      {props.label !== undefined ? <Text style={[styles.label, { color: theme.inkMuted }]}>{props.label}</Text> : null}
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={theme.inkSubtle}
        secureTextEntry={props.secure === true}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={props.multiline === true}
        keyboardType={props.keyboardType ?? "default"}
        style={[styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: 4 },
  input: {
    borderRadius: radius.thumb,
    borderWidth: 1,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
