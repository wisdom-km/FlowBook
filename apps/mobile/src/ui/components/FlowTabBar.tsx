import { useEffect, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Layers, ReceiptText, Sparkles, Wallet } from "lucide-react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, typeRole, type WorkspaceKind } from "../tokens/tokens";

export type FlowTabId = "ai" | "ledger" | "books" | "assets";

interface FlowTabBarProps {
  readonly selected: FlowTabId;
  readonly kind: WorkspaceKind;
  readonly onSelect: (tab: FlowTabId) => void;
}

const TABS: readonly {
  readonly id: FlowTabId;
  readonly label: string;
  readonly Icon: typeof Sparkles;
}[] = [
  { id: "ai", label: "AI 助手", Icon: Sparkles },
  { id: "ledger", label: "流水", Icon: ReceiptText },
  { id: "books", label: "账务", Icon: Layers },
  { id: "assets", label: "资产", Icon: Wallet },
];

export function FlowTabBar(props: FlowTabBarProps) {
  const insets = useSafeAreaInsets();
  const theme = useAppTheme();
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setHidden(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setHidden(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  if (hidden) {
    return null;
  }
  return (
    <View style={[styles.bar, { backgroundColor: theme.dock, borderTopColor: theme.border, borderTopWidth: 0.8, paddingBottom: insets.bottom }]}>
      {TABS.map((tab) => {
        const active = tab.id === props.selected;
        const tint = active ? theme.primary : theme.inkMuted;
        const Icon = tab.Icon;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tab.label}
            onPress={() => props.onSelect(tab.id)}
            style={styles.tab}
          >
            <Icon color={tint} size={22} strokeWidth={ICON_STROKE} />
            <Text style={[styles.label, { color: tint }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
  },
  tab: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    paddingVertical: 6,
  },
  label: {
    fontSize: 11,
    fontWeight: typeRole.emphasis,
    marginTop: 2,
  },
});
