import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Building2, FileUp, MessageSquarePlus, Pin, ScanLine, Search, Settings, SquarePen, Trash2, User } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import type { ChatSessionSummary } from "../../composition/chatHistory";
import { AppMark } from "../components/AppMark";
import { calendarPaint } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, typeRole } from "../tokens/tokens";

interface SidebarDrawerProps {
  readonly open: boolean;
  readonly controller: AppController;
  readonly reloadKey: number;
  readonly onClose: () => void;
  readonly onNewChat: () => void;
  readonly onManual: () => void;
  readonly onScan: () => void;
  readonly onImport: () => void;
  readonly onOpenSwitch: () => void;
  readonly onOpenSettings: () => void;
  readonly onChanged: () => void;
}

const SHORTCUTS = [
  { label: "新对话", Icon: MessageSquarePlus },
  { label: "手动记一笔", Icon: SquarePen },
  { label: "识票与批量确认", Icon: ScanLine },
  { label: "账单导入", Icon: FileUp },
] as const;

export function SidebarDrawer(props: SidebarDrawerProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const workspace = props.controller.currentWorkspace();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [pinned, setPinned] = useState<readonly ChatSessionSummary[]>([]);
  const [recent, setRecent] = useState<readonly ChatSessionSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const note = (result: { readonly ok?: boolean; readonly message?: string; readonly requestId?: string; readonly id?: string }): boolean => {
    if (result.ok === false) {
      setProblem(`${result.message ?? "没有完成"} ${result.requestId ?? ""}`.trim());
      return true;
    }
    setProblem(null);
    return false;
  };
  useEffect(() => {
    if (!props.open) {
      return;
    }
    let live = true;
    void props.controller.listChatSessions(query).then((list) => {
      if (!live) {
        return;
      }
      setPinned(list.pinned);
      setRecent(list.recent);
      setSelectedId(list.selectedId);
    });
    return () => {
      live = false;
    };
  }, [props.open, props.reloadKey, props.controller, query]);
  if (!props.open) {
    return null;
  }
  const run = (label: string) => {
    if (label === "新对话") {
      void props.controller.createChatSession().then((created) => {
        if (note(created)) {
          return;
        }
        props.onChanged();
        props.onNewChat();
      });
      return;
    }
    if (label === "手动记一笔") {
      props.onManual();
    } else if (label === "识票与批量确认") {
      props.onScan();
    } else {
      props.onImport();
    }
  };
  const paint = (row: ChatSessionSummary) => {
    const on = row.id === selectedId;
    return (
      <Pressable
        key={row.id}
        accessibilityRole="button"
        onPress={() => {
          void props.controller.selectChatSession(row.id).then((found) => {
            if (note(found)) {
              return;
            }
            props.onChanged();
            props.onClose();
          });
        }}
        style={[styles.session, { backgroundColor: on ? theme.primary : "transparent" }]}
      >
        <Text numberOfLines={1} style={[styles.sessionText, { color: on ? theme.onPrimary : theme.ink }]}>{row.title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={row.pinned ? "取消置顶" : "置顶"} onPress={() => {
          void props.controller.togglePinChatSession(row.id).then((pinnedRow) => {
            if (!note(pinnedRow)) {
              props.onChanged();
            }
          });
        }} style={styles.iconHit}>
          <Pin color={on ? theme.onPrimary : theme.inkSubtle} size={15} strokeWidth={ICON_STROKE} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="删除对话" onPress={() => {
          void props.controller.deleteChatSession(row.id).then((removed) => {
            if (!note(removed)) {
              props.onChanged();
            }
          });
        }} style={styles.iconHit}>
          <Trash2 color={on ? theme.onPrimary : theme.inkSubtle} size={15} strokeWidth={ICON_STROKE} />
        </Pressable>
      </Pressable>
    );
  };
  const LedgerIcon = workspace?.type === "company" ? Building2 : User;
  return (
    <View style={styles.fill}>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭侧栏" onPress={props.onClose} style={[styles.scrim, { backgroundColor: calendarPaint.scrim }]} />
      <View style={[styles.panel, { backgroundColor: theme.sidebar, borderRightColor: theme.border, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.brand}>
          <AppMark size={24} />
          <Text style={[styles.title, { color: theme.ink }]}>流记</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="搜索对话" onPress={() => setSearching((value) => !value)} style={styles.iconHit}>
            <Search color={theme.ink} size={22} strokeWidth={ICON_STROKE} />
          </Pressable>
        </View>
        {searching ? (
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜索历史对话"
            placeholderTextColor={theme.inkSubtle}
            style={[styles.search, { borderColor: theme.border, color: theme.ink, backgroundColor: theme.card }]}
          />
        ) : null}
        {SHORTCUTS.map((item) => (
          <Pressable key={item.label} accessibilityRole="button" onPress={() => run(item.label)} style={styles.shortcut}>
            <item.Icon color={theme.ink} size={20} strokeWidth={ICON_STROKE} />
            <Text style={[styles.shortcutText, { color: theme.ink }]}>{item.label}</Text>
          </Pressable>
        ))}
        {problem !== null ? <Text selectable style={[styles.problem, { color: color.danger }]}>{problem}</Text> : null}
        <View style={[styles.rule, { backgroundColor: theme.border }]} />
        <ScrollView style={styles.list}>
          {pinned.length > 0 ? <Text style={[styles.group, { color: theme.inkMuted }]}>置顶</Text> : null}
          {pinned.map(paint)}
          <Text style={[styles.group, { color: theme.inkMuted }]}>最近</Text>
          {recent.map(paint)}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: theme.border }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="切换账本" onPress={props.onOpenSwitch} style={styles.ledger}>
            <View style={[styles.ledgerBadge, { backgroundColor: theme.wash }]}>
              <LedgerIcon color={theme.ink} size={16} strokeWidth={ICON_STROKE} />
            </View>
            <Text numberOfLines={1} style={[styles.ledgerName, { color: theme.ink }]}>{workspace?.name ?? "账本"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="设置" onPress={props.onOpenSettings} style={styles.iconHit}>
            <Settings color={theme.ink} size={22} strokeWidth={ICON_STROKE} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, flexDirection: "row" },
  scrim: { ...StyleSheet.absoluteFill },
  panel: { borderRightWidth: 1, height: "100%", width: "82%" },
  brand: { alignItems: "center", flexDirection: "row", gap: 8, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 16, paddingTop: 8 },
  title: { flex: 1, fontSize: 20, fontWeight: typeRole.emphasis },
  search: { borderRadius: 12, borderWidth: 1, marginHorizontal: 16, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  shortcut: { alignItems: "center", flexDirection: "row", gap: 10, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 16 },
  shortcutText: { fontWeight: typeRole.emphasis },
  problem: { marginHorizontal: 16, marginTop: 4 },
  rule: { height: 1, marginHorizontal: 16, marginTop: 8, marginBottom: 4 },
  list: { flex: 1, marginTop: 0 },
  group: { fontSize: 12, marginLeft: 16, marginTop: 10, marginBottom: 8 },
  session: { alignItems: "center", borderRadius: 14, flexDirection: "row", marginHorizontal: 12, marginVertical: 3, minHeight: 46, paddingLeft: 14 },
  sessionText: { flex: 1, fontWeight: typeRole.emphasis },
  iconHit: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  footer: { alignItems: "center", borderTopWidth: 1, flexDirection: "row", paddingHorizontal: 8 },
  ledger: { alignItems: "center", flex: 1, flexDirection: "row", gap: 8, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 8 },
  ledgerBadge: { alignItems: "center", borderRadius: 16, height: 32, justifyContent: "center", width: 32 },
  ledgerName: { flex: 1, fontWeight: typeRole.emphasis },
});
