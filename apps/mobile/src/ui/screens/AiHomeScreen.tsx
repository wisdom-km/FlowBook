import { useEffect, useRef, useState } from "react";
import { FlatList, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ArrowUp, Menu, SquarePen } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { AiBubble } from "../components/AiBubble";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { WorkspacePill } from "../components/WorkspacePill";
import type { ChatMessageModel } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

interface AiHomeScreenProps {
  readonly controller: AppController;
  readonly onOpenSwitch: () => void;
  readonly onOpenManual: () => void;
  readonly onOpenCard: (cardId: string) => void;
  readonly onOpenMenu: () => void;
  readonly onOpenBatch: () => void;
  readonly onChange: () => void;
}

export function AiHomeScreen(props: AiHomeScreenProps) {
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  const theme = useAppTheme();
  const strip = props.controller.homeStrip();
  const [collapsed, setCollapsed] = useState(false);
  const [live, setLive] = useState("");
  const [draft, setDraft] = useState(props.controller.draft());
  const workspaceId = workspace?.id ?? null;
  const restoredBook = useRef<string | null>(null);
  useEffect(() => {
    setDraft(props.controller.draft());
    if (workspaceId === null || props.controller.messages().length > 0 || restoredBook.current === workspaceId) {
      return;
    }
    let live = true;
    void props.controller.listChatSessions("").then((list) => {
      if (!live || props.controller.messages().length > 0) {
        return;
      }
      restoredBook.current = workspaceId;
      const newest = [...list.pinned, ...list.recent].reduce<(typeof list.recent)[number] | null>((best, row) => {
        return best === null || row.updatedAt > best.updatedAt ? row : best;
      }, null);
      if (newest !== null) {
        void props.controller.selectChatSession(newest.id).then(() => props.onChange());
      }
    });
    return () => {
      live = false;
    };
  }, [workspaceId, props.controller, props.onChange]);
  const messages = props.controller.messages();
  const listRef = useRef<FlatList<ChatMessageModel>>(null);
  const stick = () => {
    props.controller.beginProgrammaticScroll();
    listRef.current?.scrollToEnd({ animated: false });
    requestAnimationFrame(() => props.controller.endProgrammaticScroll());
  };
  const send = () => {
    const text = draft.trim();
    if (text.length === 0) {
      return;
    }
    setDraft("");
    Keyboard.dismiss();
    void props.controller.sendMessage(text, (delta) => setLive(delta.text)).then(() => {
      setLive("");
      props.onChange();
      stick();
    });
  };
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="打开侧栏" onPress={props.onOpenMenu} style={styles.side}>
          <Menu color={theme.ink} size={22} strokeWidth={ICON_STROKE} />
        </Pressable>
        <WorkspacePill kind={kind} name={workspace?.name ?? "还没有账本"} onPress={props.onOpenSwitch} />
        <Pressable accessibilityRole="button" accessibilityLabel="手动记一笔" onPress={props.onOpenManual} style={styles.side}>
          <SquarePen color={theme.ink} size={22} strokeWidth={ICON_STROKE} />
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" onPress={() => setCollapsed((value) => !value)} style={[styles.strip, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.stripText, { color: theme.ink }]}>
          {collapsed ? "展开行动项" : `待审 ${strip.reviewCount} · 待确认 ${strip.confirmCount} · 临期 ${strip.dueCount}`}
        </Text>
      </Pressable>
      {!props.controller.aiAvailable() ? <Text style={[styles.degrade, { color: color.warning }]}>还没有配置对话模型，或当前离线。请用右上角手动记一笔。</Text> : null}
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(item) => item.id}
        style={styles.list}
        onScrollBeginDrag={() => props.controller.beginUserDrag()}
        onScrollEndDrag={() => props.controller.endUserDrag()}
        onScroll={() => {
          props.controller.noteScroll();
          if (props.controller.dismissKeyboard()) {
            Keyboard.dismiss();
            props.controller.clearDismissKeyboard();
          }
        }}
        onContentSizeChange={stick}
        ListEmptyComponent={<Text style={[styles.empty, { color: theme.inkMuted }]}>直接说你要记的账。模型未配置时也可以手动记。</Text>}
        renderItem={({ item }) => (
          <AiBubble
            role={item.role}
            kind={kind}
            text={item.text}
            blocks={item.blocks}
            alert={item.alert}
            thinking={null}
            cards={item.cards}
            hiddenCount={item.hiddenCount}
            onPressCard={props.onOpenCard}
          />
        )}
      />
      {live.length > 0 ? <Text style={[styles.live, { color: theme.inkMuted }]}>{live}</Text> : null}
      <View style={styles.composerRow}>
        <View style={[styles.composer, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="选择票据或照片" onPress={props.onOpenBatch} style={styles.plus}>
            <Text style={[styles.plusText, { color: theme.ink }]}>+</Text>
          </Pressable>
          <TextInput
            multiline
            value={draft}
            placeholder="记一笔，或问这个账本"
            placeholderTextColor={theme.inkSubtle}
            onChangeText={(text) => {
              setDraft(text);
              props.controller.setDraft(text);
            }}
            style={[styles.input, { color: theme.ink }]}
          />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="发送" onPress={send} style={[styles.send, { backgroundColor: theme.primary }]}>
          <ArrowUp color={theme.onPrimary} size={20} strokeWidth={ICON_STROKE} />
        </Pressable>
      </View>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 4 },
  side: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  strip: { alignSelf: "center", borderRadius: radius.pill, borderWidth: 1, justifyContent: "center", marginTop: 4, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 14 },
  stripText: { fontWeight: typeRole.emphasis },
  degrade: { fontWeight: typeRole.emphasis, paddingHorizontal: 16, paddingTop: 8 },
  list: { flex: 1, paddingHorizontal: 12 },
  empty: { padding: 16 },
  live: { paddingHorizontal: 16 },
  composerRow: { alignItems: "flex-end", flexDirection: "row", gap: 8, padding: 12 },
  composer: { alignItems: "flex-end", borderRadius: 24, borderWidth: 1, flex: 1, flexDirection: "row" },
  plus: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  plusText: { fontSize: 24, fontWeight: typeRole.emphasis },
  input: { flex: 1, maxHeight: 120, minHeight: MIN_TOUCH_TARGET, paddingRight: 12 },
  send: { alignItems: "center", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
});
