import { type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, View, type StyleProp, type ViewStyle } from "react-native";

interface KeyboardSafeViewProps {
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
}

export function KeyboardSafeView(props: KeyboardSafeViewProps) {
  if (Platform.OS === "ios") {
    return (
      <KeyboardAvoidingView behavior="padding" style={[{ flex: 1 }, props.style]}>
        {props.children}
      </KeyboardAvoidingView>
    );
  }
  return <View style={[{ flex: 1 }, props.style]}>{props.children}</View>;
}
