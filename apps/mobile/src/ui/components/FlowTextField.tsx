import { StyleSheet, Text, TextInput, View } from "react-native";
import { MIN_TOUCH_TARGET, color, radius } from "../tokens/tokens";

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
  return (
    <View>
      {props.label !== undefined ? <Text style={styles.label}>{props.label}</Text> : null}
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={color.inkSubtle}
        secureTextEntry={props.secure === true}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={props.multiline === true}
        keyboardType={props.keyboardType ?? "default"}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: color.inkMuted, marginBottom: 4 },
  input: {
    backgroundColor: color.canvas,
    borderColor: color.border,
    borderRadius: radius.thumb,
    borderWidth: 1,
    color: color.ink,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
