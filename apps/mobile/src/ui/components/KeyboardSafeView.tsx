import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, View, type KeyboardEvent, type StyleProp, type ViewStyle } from "react-native";

interface KeyboardSafeViewProps {
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
}

export function KeyboardSafeView(props: KeyboardSafeViewProps) {
  const [pad, setPad] = useState(0);
  useEffect(() => {
    if (Platform.OS === "ios") {
      return;
    }
    const show = Keyboard.addListener("keyboardDidShow", (event: KeyboardEvent) => {
      setPad(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      setPad(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  if (Platform.OS === "ios") {
    return (
      <KeyboardAvoidingView behavior="padding" style={[{ flex: 1 }, props.style]}>
        {props.children}
      </KeyboardAvoidingView>
    );
  }
  return <View style={[{ flex: 1, paddingBottom: pad }, props.style]}>{props.children}</View>;
}
