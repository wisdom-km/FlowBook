import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Layers, ReceiptText, Sparkles, Wallet } from "lucide-react-native";
import { chatAccent, chatSurface } from "../tokens/chatSurface";
import { useAppTheme } from "../tokens/ThemeContext";
import { type WorkspaceKind } from "../tokens/tokens";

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
  return (
    <View style={[styles.bar, { backgroundColor: chatSurface.white, borderTopColor: theme.border }]}>
      <View style={styles.row}>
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
              <View
                key={`${tab.id}-${active ? "on" : "off"}`}
                style={[styles.capsule, { backgroundColor: active ? chatAccent(props.kind) : "transparent", borderRadius: 10 }]}
              >
                <Icon color={active ? chatSurface.white : chatSurface.muted} size={24} strokeWidth={2} />
              </View>
              <Text style={[styles.label, { color: active ? chatAccent(props.kind) : chatSurface.muted, fontWeight: active ? "700" : "400" }]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: insets.bottom, backgroundColor: chatSurface.white }} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: 0.8, width: "100%" },
  row: { flexDirection: "row", minHeight: 58 },
  tab: { alignItems: "center", flex: 1, justifyContent: "center", paddingBottom: 6, paddingTop: 6 },
  capsule: { alignItems: "center", borderRadius: 10, height: 30, justifyContent: "center", overflow: "hidden", width: 52 },
  label: { fontSize: 12, lineHeight: 16, marginTop: 4, textAlign: "center" },
});
