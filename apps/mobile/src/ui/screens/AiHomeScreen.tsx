import { useEffect, useRef, useState } from "react";
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { AiBubble } from "../components/AiBubble";
import { WorkspacePill } from "../components/WorkspacePill";
import type { ChatMessageModel } from "../model/core5Models";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme } from "../tokens/tokens";

interface AiHomeScreenProps {
  readonly controller: AppController;
  readonly onOpenSwitch: () => void;
  readonly onOpenManual: () => void;
  readonly onOpenCard: (cardId: string) => void;
  readonly onOpenSettings: () => void;
  readonly onOpenBatch: () => void;
  readonly onChange: () => void;
}

export function AiHomeScreen(props: AiHomeScreenProps) {
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  const theme = workspaceTheme(kind);
  const strip = props.controller.homeStrip();
  const [collapsed, setCollapsed] = useState(false);
  const [live, setLive] = useState("");
  const [draft, setDraft] = useState(props.controller.draft());
  const workspaceId = workspace?.id ?? null;
  useEffect(() => {
    setDraft(props.controller.draft());
  }, [workspaceId, props.controller]);
  const messages = props.controller.messages();
  const listRef = useRef<FlatList<ChatMessageModel>>(null);
  const stick = () => {
    props.controller.beginProgrammaticScroll();
    listRef.current?.scrollToEnd({ animated: false });
    requestAnimationFrame(() => props.controller.endProgrammaticScroll());
  };
  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="设置" onPress={props.onOpenSettings} style={styles.left}>
          <Text style={[styles.manualText, { color: theme.primary }]}>设置</Text>
        </Pressable>
        <WorkspacePill kind={kind} name={workspace?.name ?? "还没有账本"} onPress={props.onOpenSwitch} />
        <Pressable accessibilityRole="button" accessibilityLabel="手动记一笔" onPress={props.onOpenManual} style={styles.manual}>
          <Text style={[styles.manualText, { color: theme.primary }]}>手动记一笔</Text>
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" onPress={() => setCollapsed((value) => !value)} style={styles.strip}>
        <Text style={styles.stripText}>
          {collapsed
            ? "展开行动项"
            : `待审 ${strip.reviewCount}  待确认 ${strip.confirmCount}  临期 ${strip.dueCount}`}
        </Text>
      </Pressable>
      {strip.confirmCount > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="批量确认" onPress={props.onOpenBatch} style={styles.strip}>
          <Text style={[styles.stripText, { color: theme.primary }]}>批量确认</Text>
        </Pressable>
      ) : null}
      {!props.controller.aiAvailable() ? (
        <Text style={styles.degrade}>还没有配置对话模型，或当前离线。请用右上角「手动记一笔」。</Text>
      ) : null}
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
        ListEmptyComponent={<Text style={styles.empty}>直接说你要记的账。模型未配置时也可以手动记。</Text>}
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
      {live.length > 0 ? <Text style={styles.live}>{live}</Text> : null}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.composer}>
        <TextInput
          multiline
          value={draft}
          placeholder="记一笔，或问这个账本"
          placeholderTextColor={color.inkSubtle}
          onChangeText={(text) => {
            setDraft(text);
            props.controller.setDraft(text);
          }}
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="发送"
          style={styles.send}
          onPress={() => {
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
          }}
        >
          <Text style={[styles.sendText, { color: theme.primary }]}>发送</Text>
        </Pressable>
      </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  top: { alignItems: "center", flexDirection: "row", paddingHorizontal: 12, paddingTop: 8 },
  left: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, width: 88 },
  manual: { alignItems: "flex-end", minHeight: MIN_TOUCH_TARGET, justifyContent: "center", width: 88 },
  manualText: { fontWeight: typeRole.emphasis },
  strip: { minHeight: MIN_TOUCH_TARGET, justifyContent: "center", paddingHorizontal: 16 },
  stripText: { color: color.ink, fontWeight: typeRole.emphasis },
  degrade: { color: color.warning, fontWeight: typeRole.emphasis, paddingHorizontal: 16 },
  list: { flex: 1, paddingHorizontal: 12 },
  empty: { color: color.inkMuted, padding: 16 },
  live: { color: color.inkMuted, paddingHorizontal: 16 },
  composer: {
    alignItems: "flex-end",
    backgroundColor: color.surface,
    borderTopColor: color.border,
    borderTopWidth: 1,
    flexDirection: "row",
    padding: 8,
  },
  input: { color: color.ink, flex: 1, maxHeight: 120, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 8 },
  send: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  sendText: { fontWeight: typeRole.emphasis },
});
