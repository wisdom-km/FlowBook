import { CopyNotice } from "../components/CopyNotice";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type NativeScrollEvent } from "react-native";
import { ArrowUp, ChevronRight, Menu, Plus, X } from "lucide-react-native";
import { unpackAssistantReply } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import type { FinanceDetailHandler } from "../model/financeReadView";
import { AiBubble } from "../components/AiBubble";
import { ComposerAttachTray } from "../components/ComposerAttachTray";
import { PdfPageSelectSheet } from "../components/PdfPageSelectSheet";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { WorkspacePill } from "../components/WorkspacePill";
import { chatSurface } from "../tokens/chatSurface";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";
import { useHomeAttach } from "./useHomeAttach";
const IME_SETTLE_DELAYS_MS = [80, 240] as const;
interface AiHomeScreenProps {
  readonly controller: AppController;
  readonly onOpenSwitch: () => void;
  readonly onFinanceDetail: FinanceDetailHandler;
  readonly onOpenManual: () => void;
  readonly onOpenCard: (cardId: string, reminderOnly?: true) => void;
  readonly onOpenMenu: () => void;
  readonly onOpenBatch: () => void;
  readonly onOpenImport: () => void;
  readonly onChange: () => void;
}
export function AiHomeScreen(props: AiHomeScreenProps) {
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  const theme = useAppTheme();
  const strip = props.controller.homeStrip();
  const [copy, setCopy] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [live, setLive] = useState("");
  const [liveThinking, setLiveThinking] = useState("");
  const [pending, setPending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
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
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const awayFromTail = useRef(false);
  const userDraggingRef = useRef(false);
  const keyboardOpenRef = useRef(false);
  const contentHeightRef = useRef(0);
  const layoutHeightRef = useRef(0);
  const mountedRef = useRef(true);
  const syncAway = (native: NativeScrollEvent): void => {
    const gap = native.contentSize.height - native.layoutMeasurement.height - native.contentOffset.y;
    awayFromTail.current = gap > 48;
  };
  const firstMessageId = messages[0]?.id ?? null;
  const stick = () => {
    props.controller.beginProgrammaticScroll();
    if (contentHeightRef.current > 0 && layoutHeightRef.current > 0) {
      const maxOffset = Math.max(0, contentHeightRef.current - layoutHeightRef.current);
      scrollRef.current?.scrollTo({ y: maxOffset, animated: false });
    } else {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
    requestAnimationFrame(() => props.controller.endProgrammaticScroll());
  };
  const stickRef = useRef(stick);
  stickRef.current = stick;
  const followTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const clearSettleTimers = (): void => {
    for (const timer of settleTimersRef.current) {
      clearTimeout(timer);
    }
    settleTimersRef.current = [];
  };
  const stickIfFollowing = (): void => {
    if (mountedRef.current && !awayFromTail.current && !userDraggingRef.current) {
      stickRef.current();
    }
  };
  useEffect(() => {
    return () => {
      mountedRef.current = false;
      if (followTimer.current !== null) {
        clearTimeout(followTimer.current);
      }
      clearSettleTimers();
    };
  }, []);
  const followExpand = (): void => {
    awayFromTail.current = false;
    userDraggingRef.current = false;
    requestAnimationFrame(() => requestAnimationFrame(() => stickRef.current()));
    if (followTimer.current !== null) {
      clearTimeout(followTimer.current);
    }
    followTimer.current = setTimeout(() => {
      if (!awayFromTail.current && !userDraggingRef.current) {
        stickRef.current();
      }
    }, 60);
  };
  useEffect(() => {
    awayFromTail.current = false;
    contentHeightRef.current = 0;
    clearSettleTimers();
  }, [workspaceId, firstMessageId]);
  const scheduleTailSettle = (): void => {
    clearSettleTimers();
    requestAnimationFrame(() => {
      stickIfFollowing();
    });
    for (const delay of IME_SETTLE_DELAYS_MS) {
      settleTimersRef.current.push(setTimeout(() => {
        stickIfFollowing();
      }, delay));
    }
  };
  const tailId = messages[messages.length - 1]?.id ?? "";
  useEffect(() => {
    if (!awayFromTail.current && !userDraggingRef.current) {
      requestAnimationFrame(() => stickRef.current());
    }
  }, [messages.length, tailId, live.length, liveThinking.length, pending]);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => {
      keyboardOpenRef.current = true;
      requestAnimationFrame(() => {
        if (keyboardOpenRef.current && !awayFromTail.current && !userDraggingRef.current) {
          stickRef.current();
        }
      });
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      keyboardOpenRef.current = false;
      requestAnimationFrame(() => {
        stickIfFollowing();
      });
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [props.controller]);
  const send = () => {
    const text = draft.trim();
    if (text.length === 0 || pending) {
      return;
    }
    awayFromTail.current = false;
    userDraggingRef.current = false;
    requestAnimationFrame(() => requestAnimationFrame(() => stickRef.current()));
    scheduleTailSettle();
    setDraft("");
    setLive("");
    setLiveThinking("");
    setSendError(null);
    setPending(true);
    Keyboard.dismiss();
    void props.controller.sendMessage(text, (delta) => {
      setLive(delta.text);
      setLiveThinking(delta.reasoningText ?? "");
    }).then((result) => {
      if ("ok" in result && result.ok === false) {
        setSendError(`${result.message} ${result.requestId}`);
      }
      props.onChange();
      if (!awayFromTail.current && !userDraggingRef.current) {
        stick();
      }
    }).catch(() => {
      setSendError("这次发送没有完成。请再试一次。");
    }).finally(() => {
      setLive("");
      setLiveThinking("");
      setPending(false);
    });
    props.onChange();
  };
  const liveBody = (() => {
    const trimmed = live.trim();
    if (trimmed.length === 0) {
      return "";
    }
    if (trimmed.startsWith("{") || trimmed.startsWith("```")) {
      return unpackAssistantReply(live).say.trim();
    }
    return live;
  })();
  const canSend = draft.trim().length > 0 && !pending;
  const attach = useHomeAttach({
    controller: props.controller,
    onChange: props.onChange,
    onOpenCard: props.onOpenCard,
    onOpenImport: props.onOpenImport,
  });
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: chatSurface.canvas }]}>
      <ScreenTopBar backgroundColor={chatSurface.white}
        left={(
          <Pressable accessibilityRole="button" accessibilityLabel="打开侧栏" onPress={props.onOpenMenu} style={styles.side}>
            <Menu color={theme.ink} size={22} strokeWidth={ICON_STROKE} />
          </Pressable>
        )}
        title={<WorkspacePill kind={kind} name={workspace?.name ?? "还没有账本"} onPress={props.onOpenSwitch} />}
        right={(
          <Pressable accessibilityRole="button" accessibilityLabel="手动记一笔" onPress={props.onOpenManual} style={styles.side}>
            <Text style={{ color: chatSurface.body, fontWeight: "700" }}>记一笔</Text>
          </Pressable>
        )}
      />
      {(kind === "company" || strip.confirmCount > 0) && <Pressable
        accessibilityRole="button"
        hitSlop={{ top: 5, bottom: 5 }}
        onPress={() => {
          if ((kind === "personal" || !collapsed) && strip.confirmCount > 0) {
            props.onOpenBatch();
            return;
          }
          setCollapsed((value) => !value);
        }}
        style={[styles.strip, { backgroundColor: theme.wash }]}
      >
        <Text style={[styles.stripText, { color: theme.ink }]}>
          {kind === "personal" ? `待确认 ${strip.confirmCount}` : collapsed ? "展开行动项" : `待审 ${strip.reviewCount} · 待确认 ${strip.confirmCount} · 临期 ${strip.dueCount}`}
        </Text>
        <ChevronRight color={theme.inkMuted} size={14} strokeWidth={ICON_STROKE} />
      </Pressable>}
      {!props.controller.aiAvailable() ? <Text style={[styles.degrade, { color: color.warning }]}>还没有配置对话模型，或当前离线。请用右上角手动记一笔。</Text> : null}
      <ScrollView
        ref={scrollRef}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onContentSizeChange={(_width, height) => {
          contentHeightRef.current = height;
          stickIfFollowing();
          requestAnimationFrame(() => {
            stickIfFollowing();
          });
        }}
        onLayout={(event) => {
          layoutHeightRef.current = event.nativeEvent.layout.height;
          stickIfFollowing();
        }}
        onScrollBeginDrag={() => {
          userDraggingRef.current = true;
          props.controller.beginUserDrag();
        }}
        onScroll={(event) => {
          if (userDraggingRef.current) {
            syncAway(event.nativeEvent);
          }
          props.controller.noteScroll();
          if (props.controller.dismissKeyboard()) {
            Keyboard.dismiss();
            props.controller.clearDismissKeyboard();
          }
        }}
        onScrollEndDrag={(event) => {
          syncAway(event.nativeEvent);
          userDraggingRef.current = false;
          props.controller.endUserDrag();
        }}
        onMomentumScrollBegin={() => {
          userDraggingRef.current = true;
          props.controller.beginUserDrag();
        }}
        onMomentumScrollEnd={(event) => {
          syncAway(event.nativeEvent);
          userDraggingRef.current = false;
          props.controller.endUserDrag();
        }}
      >
        {messages.length === 0 ? <Text style={[styles.empty, { color: theme.inkMuted }]}>直接说你要记的账。模型未配置时也可以手动记。</Text> : null}
        {messages.map((item, index) => (
          <AiBubble onCopied={() => setCopy(n => n + 1)}
            key={item.id}
            role={item.role}
            text={item.text}
            blocks={item.blocks}
            alert={item.alert}
            thinking={item.thinking}
            thoughtSeconds={item.thoughtSeconds}
            cards={item.cards}
            financialReminder={item.financialReminder} financeRead={item.financeRead}
            hiddenCount={item.hiddenCount}
            onPressCard={props.onOpenCard} onFinanceDetail={props.onFinanceDetail}
            onSimulation={(id, decision, kind) => {
              if (kind === "reminder") void props.controller.resolveAssistantReminder(id, decision).then(props.onChange);
              else if (decision !== "select") { props.controller.resolveAssistantSimulation(id, decision); props.onChange(); }
            }}
            onLayoutExpand={index === messages.length - 1 ? followExpand : undefined}
          />
        ))}
        {pending ? (
          <AiBubble onCopied={() => setCopy(n => n + 1)}
            role="assistant"
            text={liveBody}
            blocks={[]}
            alert={null}
            thinking={liveThinking}
            thoughtSeconds={0}
            live={true}
            defaultThinkingOpen={true}
            cards={[]}
            hiddenCount={0}
            onPressCard={props.onOpenCard}
            onLayoutExpand={followExpand}
          />
        ) : null}
        <View style={styles.tailSpace} />
      </ScrollView>
      {sendError !== null ? <Text selectable style={[styles.degrade, { color: color.danger }]}>{sendError}</Text> : null}
      {attach.status !== null ? <Text style={[styles.status, { color: theme.inkMuted }]}>{attach.status}</Text> : null}
      <View style={styles.composerRow}>
        <View style={[styles.composer, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={attach.trayOpen ? "关闭附件" : "选择票据或照片"} onPress={attach.toggleTray} style={styles.plus}>
            {attach.trayOpen ? <X color={theme.ink} size={22} strokeWidth={ICON_STROKE} /> : <Plus color={theme.ink} size={22} strokeWidth={ICON_STROKE} />}
          </Pressable>
          <TextInput
            value={draft}
            placeholder="记一笔，或问这个账本"
            placeholderTextColor={chatSurface.muted}
            returnKeyType="send"
            onFocus={attach.closeTray}
            onSubmitEditing={send}
            onChangeText={(text) => {
              setDraft(text);
              props.controller.setDraft(text);
            }}
            style={[styles.input, { color: theme.ink }]}
          />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="发送" disabled={!canSend} onPress={send} style={[styles.send, { backgroundColor: canSend ? theme.primary : theme.wash }]}>
          <ArrowUp color={canSend ? theme.onPrimary : theme.inkMuted} size={20} strokeWidth={ICON_STROKE} />
        </Pressable>
      </View>
      {attach.trayOpen ? <ComposerAttachTray onAlbum={attach.onAlbum} onCamera={attach.onCamera} onImport={attach.onImport} onPdf={attach.onPdf} /> : null}
      {attach.pdf === null ? null : (
        <PdfPageSelectSheet
          visible
          kind={kind}
          name={attach.pdf.name}
          totalPages={attach.pdf.totalPages}
          suggestedPages={attach.pdf.suggestedPages}
          selected={attach.pdf.selected}
          onToggle={attach.pdf.onToggle}
          onUseSuggested={attach.pdf.onUseSuggested}
          onStart={attach.pdf.onStart}
          onClose={attach.pdf.onClose}
        />
      )}
      {copy > 0 && <CopyNotice key={copy} />}
    </KeyboardSafeView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1 },
  side: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  strip: { alignItems: "center", alignSelf: "center", borderRadius: radius.pill, flexDirection: "row", gap: 4, marginTop: 4, minHeight: 34, paddingHorizontal: 12 },
  stripText: { fontSize: 13, fontWeight: typeRole.emphasis },
  degrade: { fontWeight: typeRole.emphasis, paddingHorizontal: 16, paddingTop: 8 },
  list: { flex: 1, paddingHorizontal: 12 },
  listContent: { paddingBottom: 16 },
  tailSpace: { height: 24 },
  empty: { padding: 16 },
  status: { fontSize: 13, fontWeight: typeRole.emphasis, paddingHorizontal: 16, paddingTop: 8 },
  composerRow: { alignItems: "center", flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12 },
  composer: { alignItems: "center", borderRadius: 24, borderWidth: 1, flex: 1, flexDirection: "row", minHeight: 46, paddingRight: 8 },
  plus: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  input: { flex: 1, fontSize: 15, paddingRight: 12, paddingVertical: 10, textAlignVertical: "center" },
  send: { alignItems: "center", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
});
