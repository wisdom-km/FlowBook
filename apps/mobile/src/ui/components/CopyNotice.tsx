import { color, typeRole } from "../tokens/tokens";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { CircleCheck } from "lucide-react-native";
import { useAppTheme } from "../tokens/ThemeContext";

export function CopyNotice() {
  const theme = useAppTheme();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 1600);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return <View pointerEvents="none" accessibilityLiveRegion="polite" style={{
    position: "absolute", top: 62, alignSelf: "center", zIndex: 10, elevation: 7,
    flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16,
    backgroundColor: theme.card, paddingHorizontal: 19, paddingVertical: 12,
  }}>
    <CircleCheck color={color.success} size={21} />
    <Text style={{ color: theme.ink, fontWeight: typeRole.emphasis }}>已复制</Text>
  </View>;
}
