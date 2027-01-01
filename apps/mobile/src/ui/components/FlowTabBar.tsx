import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Layers, ReceiptText, Sparkles, Wallet } from "lucide-react-native";
import { chatSurface } from "../tokens/chatSurface";
import { useAppTheme } from "../tokens/ThemeContext";

export type FlowTabId = "ai" | "ledger" | "books" | "assets";

interface FlowTabBarProps {
  readonly selected: FlowTabId;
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
  return (
    <View style={[styles.bar, { backgroundColor: theme.chrome ?? chatSurface.white, borderTopColor: theme.border }]}>
      <View accessibilityRole="tablist" style={styles.row}>
        {TABS.map((tab) => {
          const active = tab.id === props.selected;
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
              <View style={[styles.iconPlate,{backgroundColor:active ? (theme.dockActive ?? theme.primary) : (theme.chrome ?? chatSurface.white)}]}>
                <Icon color={active ? theme.onPrimary : chatSurface.muted} size={24} strokeWidth={active ? 2.5 : 2} />
              </View>
              <Text style={[styles.label, { color: active ? (theme.dockActive ?? theme.primary) : chatSurface.muted, fontWeight: active ? "700" : "400" }]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: insets.bottom, backgroundColor: theme.chrome ?? chatSurface.white }} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: 0.8, width: "100%" },
  row: { flexDirection: "row", minHeight: 58 },
  tab: { alignItems: "center", flex: 1, justifyContent: "center", paddingBottom: 6, paddingTop: 6 },
  iconPlate: { width: 52, height: 34, overflow:"hidden", borderRadius: 13, alignItems:"center", justifyContent:"center" },
  label: { fontSize: 12, lineHeight: 16, marginTop: 4, textAlign: "center" },
});
