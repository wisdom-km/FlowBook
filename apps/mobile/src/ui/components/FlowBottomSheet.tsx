import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, View, type KeyboardEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MIN_TOUCH_TARGET, color, radius } from "../tokens/tokens";

interface FlowBottomSheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function FlowBottomSheet(props: FlowBottomSheetProps) {
  const insets = useSafeAreaInsets();
  const [pad, setPad] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (event: KeyboardEvent) => {
      setPad(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => setPad(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  if (!props.visible) {
    return null;
  }
  const bottom = pad > 0 ? 16 : Math.max(insets.bottom, 16);
  return (
    <View style={[styles.fill, { paddingBottom: pad }]}>
      <Pressable accessibilityLabel="关闭抽屉" onPress={props.onClose} style={styles.scrim} />
      <View style={styles.sheet}>
        <View style={[styles.inner, { paddingBottom: bottom }]}>{props.children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFill,
    justifyContent: "flex-end",
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: color.ink,
    minHeight: MIN_TOUCH_TARGET,
    opacity: 0.35,
  },
  sheet: {
    backgroundColor: color.surface,
    borderTopLeftRadius: radius.sheetTop,
    borderTopRightRadius: radius.sheetTop,
  },
  inner: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
});
