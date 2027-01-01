import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react-native";
import { Clipboard, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Sparkles } from "lucide-react-native";
import { parseReplyBlocks, type FormatBlock } from "@flowbook/core";
import { FinanceReadPanel } from "./FinanceReadPanel";
import type { FinanceDetailHandler, FinanceReadView } from "../model/financeReadView";
import { chatSurface } from "../tokens/chatSurface";
import type { ChatCardModel } from "../model/core5Models";
import type { FinancialReminderAction } from "../model/dailyModels";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, tabularNums, typeRole } from "../tokens/tokens";

interface AiBubbleProps {
  readonly onCopied?: () => void;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly blocks: readonly FormatBlock[];
  readonly alert: string | null;
  readonly thinking: string | null;
  readonly thoughtSeconds?: number;
  readonly live?: boolean;
  readonly defaultThinkingOpen?: boolean;
  readonly cards: readonly ChatCardModel[];
  readonly financeRead?: FinanceReadView;
  readonly onFinanceDetail?: FinanceDetailHandler;
  readonly financialReminder?: FinancialReminderAction;
  readonly hiddenCount: number;
  readonly onPressCard: (id: string, reminderOnly?: true) => void;
  readonly onSimulation?: (id: string, decision: "select" | "confirm" | "cancel", kind: ChatCardModel["toolKind"]) => void;
  readonly onLayoutExpand?: () => void;
}

function normalizeThought(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function isLongThought(text: string): boolean {
  return text.length > 180 || text.split("\n").length > 6;
}

function RichLine(props: { readonly text: string; readonly heading?: boolean; readonly inRow?: boolean; readonly callout?: boolean }) {
  const theme = useAppTheme();
  const parts = props.text.split("**");
  return (
    <Text selectable style={[props.heading ? styles.heading : styles.body, { color: props.heading ? theme.primary : theme.ink }, props.inRow ? styles.flexFill : null, props.callout ? styles.calloutText : null]}>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <Text key={`${index}-${part}`} style={styles.bold}>{part}</Text>
        ) : (
          <Text key={`${index}-${part}`}>{part}</Text>
        ),
      )}
    </Text>
  );
}

function ListBlock(props: { readonly block: Extract<FormatBlock, { kind: "ul" | "ol" }> }) {
  const theme = useAppTheme();
  const rows = props.block.kind === "ul"
    ? props.block.items.map((text) => ({ marker: "•", text }))
    : props.block.items.map((item) => ({ marker: `${item.number}.`, text: item.text }));
  return (
    <View style={styles.list}>
      {rows.map((row, step) => (
        <View key={`${props.block.kind}-${step}`} style={styles.item}>
          <Text style={[styles.marker, { color: theme.primary }]}>{row.marker}</Text>
          <RichLine text={row.text} inRow />
        </View>
      ))}
    </View>
  );
}

export function ReplyBlocks(props: { readonly blocks: readonly FormatBlock[] }) {
  const theme = useAppTheme();
  return (
    <View style={styles.blocks}>
      {props.blocks.map((block, index) => {
        if (block.kind === "spacer") {
          return <View key={`s-${index}`} style={styles.spacer} />;
        }
        if (block.kind === "paragraph") {
          return <RichLine key={`p-${index}`} text={block.text} />;
        }
        if (block.kind === "heading") {
          return <RichLine key={`h-${index}`} text={block.text} heading />;
        }
        if (block.kind === "ul" || block.kind === "ol") {
          return <ListBlock key={`${block.kind}-${index}`} block={block} />;
        }
        if (block.kind === "callout") {
          return (
            <View key={`c-${index}`} style={[styles.callout, { backgroundColor: theme.wash, borderLeftColor: theme.primary }]}>
              <RichLine text={block.text} callout />
            </View>
          );
        }
        return <View key={`d-${index}`} style={[styles.divider, { backgroundColor: theme.border }]} />;
      })}
    </View>
  );
}

function thoughtLabel(live: boolean, seconds: number): string {
  if (live) {
    return "思考中…";
  }
  return seconds > 0 ? `已思考 ${seconds}秒` : "已思考";
}

export function AiBubble(props: AiBubbleProps) {
  const [openThinking, setOpenThinking] = useState(props.defaultThinkingOpen === true);
  const [openCards, setOpenCards] = useState(false);
  const skipExpand = useRef(true);
  const thoughtHeight = useRef(0);
  const theme = useAppTheme();
  useEffect(() => {
    if (!openThinking) {
      thoughtHeight.current = 0;
    }
    if (skipExpand.current) {
      skipExpand.current = false;
      return;
    }
    props.onLayoutExpand?.();
  }, [openThinking, openCards]);
  const user = props.role === "user";
  const cleanThinking = normalizeThought(props.thinking ?? "");
  const live = props.live === true;
  const seconds = props.thoughtSeconds ?? 0;
  const hasThinking = cleanThinking.length > 0;
  const blocks = user ? [] : live ? parseReplyBlocks(props.text) : props.blocks;
  const hasBody = blocks.length > 0 || props.text.trim().length > 0;
  const visible = openCards ? props.cards : props.cards.slice(0, props.hiddenCount > 0 ? 4 : props.cards.length);
  const noteThoughtLayout = (height: number): void => {
    if (height === thoughtHeight.current) {
      return;
    }
    thoughtHeight.current = height;
    if (!live && openThinking) {
      props.onLayoutExpand?.();
    }
  };
  const plain=blocks.map(block=>{
    if(block.kind==="spacer" || block.kind==="divider")return "";
    if(block.kind==="ul")return block.items.map(row=>"• "+row).join("\n");
    if(block.kind==="ol")return block.items.map(row=>row.number+". "+row.text).join("\n");
    return block.text;
  }).join("\n").replaceAll("**","");
  const receipt=props.financeRead;
  const content=[user?props.text:plain,props.alert,receipt?.title,receipt?.source,...(receipt?.facts??[]),
    ...(receipt?.rows.map(row=>[row.label,...row.parts].join(" · "))??[]),
    ...props.cards.flatMap(card=>[card.title,card.amountLabel,card.toolResult])].filter(Boolean).join("\n");
  const body = user ? (
    props.text.trim().length > 0 ? <Text selectable style={[styles.body, { color: chatSurface.white }]}>{props.text}</Text> : null
  ) : blocks.length > 0 ? (
    <ReplyBlocks blocks={blocks} />
  ) : null;
  const extras = (
    <>
      {props.alert !== null ? (
        <View style={styles.alert}>
          <Text selectable style={styles.alertText}>{props.alert}</Text>
        </View>
      ) : null}
      {props.financeRead ? <FinanceReadPanel receipt={props.financeRead} onDetail={props.onFinanceDetail} /> : null}
      {props.financialReminder ? (
        <Pressable accessibilityRole="button" onPress={() => {
          if (props.financialReminder) props.onPressCard(props.financialReminder.id, true);
        }} style={[styles.card, { borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.primary }]}>{props.financialReminder.title}</Text>
        </Pressable>
      ) : null}
      {visible.map((card) => (
        card.simulation ? (
          <View key={card.id} style={[styles.card, { borderColor: theme.border }]}>
            <Text style={[styles.cardTitle, { color: theme.ink }]}>{card.title}</Text>
            {card.amountLabel ? <Text style={[styles.cardAmount, { color: theme.inkMuted }]}>{card.amountLabel}</Text> : null}
            {card.simulation === "pending" && card.toolResult ? <Text style={{ color: theme.ink }}>{card.toolResult}</Text> : null}
            {card.simulation === "pending" ? (
              <View style={styles.simulationActions}>
                <Pressable accessibilityRole="button" onPress={() => props.onSimulation?.(card.id, "cancel", card.toolKind)} style={styles.simulationButton}>
                  <Text style={{ color: theme.ink }}>{card.toolKind === "posting" ? "取消" : card.reminderCandidate ? "取消选择" : card.reminderAction === "cancel" ? "保留提醒" :
                    card.reminderAction === "reschedule" ? "保留原时间" : card.reminderAction === "copy" ? "放弃" : "取消"}</Text>
                </Pressable>
                {card.reminderCandidate || card.toolKind !== "reminder" || card.toolResult ? (
                  <Pressable accessibilityRole="button" onPress={() => props.onSimulation?.(card.id, card.reminderCandidate ? "select" : "confirm", card.toolKind)} style={styles.simulationButton}>
                    <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>{card.toolKind === "posting" ? (card.title==="核对重复交易"?"仍记另一笔":card.title) : card.reminderCandidate ? `选择 ${card.reminderCandidate}` :
                      card.reminderAction === "cancel" ? "确认取消" : card.reminderAction === "reschedule" ? "确认改期" :
                        card.reminderAction === "copy" ? "确认复制" : card.reminderAction === "create" ? "确认保存提醒" :
                          card.reminderAction === "snooze" ? "确认 5 分钟后再响" :
                            card.reminderAction === "undo" ? "确认恢复" :
                          card.toolKind === "account" ? "确认查看" : "确认模拟"}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <Text accessibilityLiveRegion="polite" style={{ color: theme.inkMuted }}>
                {card.toolKind === "reminder" ?
                  { confirmed: card.toolResult ?? "提醒已更新。", cancelled: "已保留原提醒。", expired: "提醒请求已失效。" }[card.simulation] : card.toolKind === "account"
                  ? { confirmed: card.toolResult ?? "账户结果已隐藏。", cancelled: "已取消读取。", expired: "查看请求已失效。" }[card.simulation]
                  : card.toolKind === "posting" ? { confirmed: card.toolResult ?? "已另记一笔。", cancelled: "已保留原记录。",
                    expired: "交易待核对卡已失效。" }[card.simulation]
                  : { confirmed: "已确认模拟，流水保持原样。", cancelled: "已取消模拟。", expired: "模拟已失效，请重新发起。" }[card.simulation]}
              </Text>
            )}
            {card.postingEntryId && props.onFinanceDetail ? (
              <Pressable accessibilityRole="button" style={styles.simulationButton}
                onPress={() => props.onFinanceDetail?.("entry", card.postingEntryId!)}>
                <Text style={{ color: theme.primary }}>查看新流水</Text>
              </Pressable>
            ) : null}
          </View>
        ) : <Pressable key={card.id} accessibilityRole="button" onPress={() => props.onPressCard(card.id)} style={[styles.card, { borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.ink }]}>{card.title}</Text>
          <Text style={[styles.cardAmount, { color: theme.inkMuted }]}>{card.amountLabel}</Text>
        </Pressable>
      ))}
      {props.hiddenCount > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setOpenCards((value) => !value)} style={styles.hit}>
          <Text style={[styles.fold, { color: theme.primary }]}>{openCards ? "收起草稿" : `展开其余 ${props.hiddenCount} 张`}</Text>
        </Pressable>
      ) : null}
    </>
  );
  if (user) {
    return <View style={[styles.userBubble, { backgroundColor: theme.primary, borderColor: theme.border }]}>{body}</View>;
  }
  const wide = blocks.some((block) => block.kind === "ul" || block.kind === "ol" || block.kind === "callout") || hasThinking || props.cards.length > 0 || !!props.financialReminder || !!props.financeRead;
  const collapsedGap = hasThinking && !openThinking && hasBody;
  const thoughtContent = (
    <View style={[styles.thoughtRail, { borderLeftColor: theme.border }]}>
      <Text style={[styles.thought, { color: theme.inkMuted }]}>{cleanThinking}</Text>
    </View>
  );
  return (
    <View style={[styles.assistant, wide ? styles.assistantWide : null]}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: theme.primary }]}>
          <Sparkles color={theme.onPrimary} size={12} strokeWidth={2} />
        </View>
        <Text style={[styles.headText, { color: theme.inkMuted }]}>流记助手</Text>
        {!live && !!content && <Pressable accessibilityLabel="复制整条回复" accessibilityRole="button"
          hitSlop={8} style={{padding:5}} onPress={()=>{ Clipboard.setString(content); props.onCopied?.(); }}>
          <Copy size={15} color={theme.inkMuted}/>
        </Pressable>}
      </View>
      <View style={[styles.assistantBubble, { backgroundColor: chatSurface.white, borderColor: theme.border }]}>
        {live && !hasBody && !hasThinking ? (
          <View style={[styles.capsule, { backgroundColor: theme.surfaceSubtle }]}>
            <Text style={[styles.capsuleText, { color: theme.inkMuted }]}>思考中…</Text>
          </View>
        ) : null}
        {hasThinking ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={{ top: 12, bottom: 12 }}
            onPress={() => setOpenThinking((value) => !value)}
            style={[styles.capsule, { backgroundColor: theme.surfaceSubtle }]}
          >
            <Text style={[styles.capsuleText, { color: theme.inkMuted, fontVariant: tabularNums }]}>{`${thoughtLabel(live, seconds)}${openThinking ? " ▾" : " ▸"}`}</Text>
          </Pressable>
        ) : null}
        {hasThinking && openThinking ? (
          <View onLayout={(event) => noteThoughtLayout(event.nativeEvent.layout.height)} style={[styles.thoughtBox, { backgroundColor: theme.surfaceSubtle }]}>
            {!isLongThought(cleanThinking) ? (
              thoughtContent
            ) : (
              <ScrollView style={styles.thoughtScroll} contentContainerStyle={styles.thoughtScrollContent} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                {thoughtContent}
              </ScrollView>
            )}
          </View>
        ) : null}
        {hasThinking && openThinking && hasBody ? <View style={[styles.rule, { backgroundColor: theme.border }]} /> : null}
        <View style={collapsedGap ? styles.afterThought : null}>
          {body}
          {extras}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  simulationActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  simulationButton: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  userBubble: {
    alignSelf: "flex-end",
    backgroundColor: "transparent",
    borderRadius: 16,
    borderWidth: 0.8,
    marginVertical: 6,
    maxWidth: "82%",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  assistant: { alignSelf: "flex-start", gap: 6, marginVertical: 6, maxWidth: "92%" },
  assistantWide: { width: "92%" },
  head: { alignItems: "center", flexDirection: "row", gap: 6 },
  badge: { alignItems: "center", borderRadius: 10, height: 20, justifyContent: "center", width: 20 },
  headText: { fontSize: 12, fontWeight: typeRole.emphasis },
  assistantBubble: { borderRadius: 16, borderWidth: 0.8, paddingHorizontal: 14, paddingVertical: 10 },
  capsule: { alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  capsuleText: { fontSize: 12, fontWeight: typeRole.emphasis },
  thoughtBox: { borderRadius: 10, marginTop: 6, paddingHorizontal: 10, paddingVertical: 7 },
  thoughtRail: { borderLeftWidth: 2.5, paddingLeft: 8 },
  thoughtScroll: { flexGrow: 0, maxHeight: 150 },
  thoughtScrollContent: { flexGrow: 0 },
  thought: { fontSize: 12.5, lineHeight: 19 },
  afterThought: { marginTop: 8 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 8 },
  blocks: { gap: 3 },
  body: { fontSize: 15, fontVariant: tabularNums, lineHeight: 21 },
  bold: { fontWeight: typeRole.emphasis },
  heading: { fontSize: 14.5, fontVariant: tabularNums, fontWeight: typeRole.emphasis, lineHeight: 20, marginTop: 4 },
  spacer: { height: 4 },
  list: { gap: 3 },
  item: { alignItems: "flex-start", flexDirection: "row" },
  marker: { fontSize: 15, fontVariant: tabularNums, fontWeight: typeRole.emphasis, lineHeight: 21, marginRight: 6 },
  callout: { borderLeftWidth: 3, borderRadius: 10, marginTop: 4, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 7 },
  flexFill: { flexShrink: 1 },
  calloutText: { fontSize: 13.5, fontVariant: tabularNums, lineHeight: 19 },
  divider: { height: 1 },
  alert: { backgroundColor: color.warningWash, borderRadius: radius.thumb, marginTop: 8, padding: 8 },
  alertText: { color: color.warning, fontWeight: typeRole.emphasis },
  card: { borderRadius: radius.card, borderWidth: 1, marginTop: 8, minHeight: MIN_TOUCH_TARGET, padding: 10 },
  cardTitle: { fontWeight: typeRole.emphasis },
  cardAmount: { fontVariant: tabularNums },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  fold: { fontWeight: typeRole.emphasis },
});
