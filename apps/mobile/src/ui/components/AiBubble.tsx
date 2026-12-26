import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Sparkles } from "lucide-react-native";
import { parseReplyBlocks, type FormatBlock } from "@flowbook/core";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, tabularNums, typeRole, type WorkspaceKind } from "../tokens/tokens";

interface DraftChip {
  readonly id: string;
  readonly title: string;
  readonly amountLabel: string;
}

interface AiBubbleProps {
  readonly role: "user" | "assistant";
  readonly kind: WorkspaceKind;
  readonly text: string;
  readonly blocks: readonly FormatBlock[];
  readonly alert: string | null;
  readonly thinking: string | null;
  readonly thoughtSeconds?: number;
  readonly live?: boolean;
  readonly defaultThinkingOpen?: boolean;
  readonly cards: readonly DraftChip[];
  readonly hiddenCount: number;
  readonly onPressCard: (id: string) => void;
  readonly onLayoutExpand?: () => void;
}

function RichLine(props: { readonly text: string; readonly heading?: boolean; readonly inRow?: boolean; readonly callout?: boolean }) {
  const theme = useAppTheme();
  const parts = props.text.split("**");
  return (
    <Text style={[props.heading ? styles.heading : styles.body, { color: theme.ink }, props.inRow ? styles.flexFill : null, props.callout ? styles.calloutText : null]}>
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
            <View key={`c-${index}`} style={[styles.callout, { backgroundColor: theme.wash }]}>
              <View style={[styles.calloutBar, { backgroundColor: theme.primary }]} />
              <RichLine text={block.text} inRow callout />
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
  const theme = useAppTheme();
  useEffect(() => {
    if (skipExpand.current) {
      skipExpand.current = false;
      return;
    }
    props.onLayoutExpand?.();
  }, [openThinking, openCards]);
  const user = props.role === "user";
  const thinking = props.thinking ?? "";
  const live = props.live === true;
  const seconds = props.thoughtSeconds ?? 0;
  const hasThinking = thinking.trim().length > 0;
  const blocks = user ? [] : live ? parseReplyBlocks(props.text) : props.blocks;
  const hasBody = blocks.length > 0 || props.text.trim().length > 0;
  const visible = openCards ? props.cards : props.cards.slice(0, props.hiddenCount > 0 ? 4 : props.cards.length);
  const body = user ? (
    props.text.trim().length > 0 ? <Text style={[styles.body, { color: theme.ink }]}>{props.text}</Text> : null
  ) : blocks.length > 0 ? (
    <ReplyBlocks blocks={blocks} />
  ) : null;
  const extras = (
    <>
      {props.alert !== null ? (
        <View style={styles.alert}>
          <Text style={styles.alertText}>{props.alert}</Text>
        </View>
      ) : null}
      {visible.map((card) => (
        <Pressable key={card.id} accessibilityRole="button" onPress={() => props.onPressCard(card.id)} style={[styles.card, { borderColor: theme.border }]}>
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
    return <View style={[styles.userBubble, { backgroundColor: theme.wash, borderColor: theme.border }]}>{body}</View>;
  }
  return (
    <View style={styles.assistant}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: theme.primary }]}>
          <Sparkles color={theme.onPrimary} size={12} strokeWidth={2} />
        </View>
        <Text style={[styles.headText, { color: theme.inkMuted }]}>流记助手</Text>
      </View>
      <View style={[styles.assistantBubble, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {live && !hasBody && !hasThinking ? (
          <View style={[styles.capsule, { backgroundColor: theme.surfaceSubtle }]}>
            <Text style={[styles.capsuleText, { color: theme.inkMuted }]}>思考中…</Text>
          </View>
        ) : null}
        {hasThinking ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={{ top: 8, bottom: 8 }}
            onPress={() => setOpenThinking((value) => !value)}
            style={[styles.capsule, { backgroundColor: theme.surfaceSubtle }]}
          >
            <Text style={[styles.capsuleText, { color: theme.inkMuted, fontVariant: tabularNums }]}>{`${thoughtLabel(live, seconds)}${openThinking ? " ▾" : " ▸"}`}</Text>
          </Pressable>
        ) : null}
        {hasThinking && openThinking ? (
          <ScrollView style={[styles.thoughtPane, { borderLeftColor: theme.border }]} nestedScrollEnabled>
            <Text style={[styles.thought, { color: theme.inkMuted }]}>{thinking}</Text>
          </ScrollView>
        ) : null}
        {hasThinking && hasBody ? <View style={[styles.rule, { backgroundColor: theme.border }]} /> : null}
        {body}
        {extras}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
  head: { alignItems: "center", flexDirection: "row", gap: 6 },
  badge: { alignItems: "center", borderRadius: 10, height: 20, justifyContent: "center", width: 20 },
  headText: { fontSize: 12, fontWeight: typeRole.emphasis },
  assistantBubble: { borderRadius: 16, borderWidth: 0.8, paddingHorizontal: 14, paddingVertical: 10 },
  capsule: { alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  capsuleText: { fontSize: 12, fontWeight: typeRole.emphasis },
  thoughtPane: { borderLeftWidth: 2, marginTop: 6, maxHeight: 160, paddingLeft: 10 },
  thought: { fontSize: 12.5, lineHeight: 19 },
  rule: { height: 0.5, marginVertical: 8 },
  blocks: { gap: 4 },
  body: { fontSize: 15, lineHeight: 22 },
  bold: { fontWeight: typeRole.emphasis },
  heading: { fontSize: 15.5, fontWeight: "700", lineHeight: 22 },
  spacer: { height: 8 },
  list: { gap: 2 },
  item: { alignItems: "flex-start", flexDirection: "row" },
  marker: { fontSize: 15, fontWeight: "700", lineHeight: 22, marginRight: 7 },
  callout: { alignItems: "stretch", borderRadius: 8, flexDirection: "row", overflow: "hidden" },
  calloutBar: { width: 3 },
  flexFill: { flex: 1 },
  calloutText: { paddingHorizontal: 10, paddingVertical: 7 },
  divider: { height: 1 },
  alert: { backgroundColor: color.warningWash, borderRadius: radius.thumb, marginTop: 8, padding: 8 },
  alertText: { color: color.warning, fontWeight: typeRole.emphasis },
  card: { borderRadius: radius.card, borderWidth: 1, marginTop: 8, minHeight: MIN_TOUCH_TARGET, padding: 10 },
  cardTitle: { fontWeight: typeRole.emphasis },
  cardAmount: {},
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  fold: { fontWeight: typeRole.emphasis },
});
