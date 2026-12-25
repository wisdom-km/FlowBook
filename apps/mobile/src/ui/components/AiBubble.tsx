import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Sparkles } from "lucide-react-native";
import type { FormatBlock } from "@flowbook/core";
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
}

function RichLine(props: { readonly text: string; readonly bold?: boolean }) {
  const theme = useAppTheme();
  const parts = props.text.split("**");
  return (
    <Text style={[styles.body, { color: theme.ink }, props.bold ? styles.bold : null]}>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <Text key={`${index}-${part}`} style={styles.bold}>
            {part}
          </Text>
        ) : (
          <Text key={`${index}-${part}`}>{part}</Text>
        ),
      )}
    </Text>
  );
}

export function ReplyBlocks(props: { readonly blocks: readonly FormatBlock[] }) {
  const theme = useAppTheme();
  return (
    <View style={styles.blocks}>
      {props.blocks.map((block, index) => {
        if (block.kind === "paragraph") {
          return <RichLine key={`p-${index}`} text={block.text} />;
        }
        if (block.kind === "heading") {
          return (
            <Text key={`h-${index}`} style={[styles.heading, { color: theme.ink }]}>
              {block.text}
            </Text>
          );
        }
        if (block.kind === "ul") {
          return (
            <View key={`u-${index}`}>
              {block.items.map((item, step) => (
                <RichLine key={`${index}-${step}`} text={`· ${item}`} />
              ))}
            </View>
          );
        }
        if (block.kind === "ol") {
          return (
            <View key={`o-${index}`}>
              {block.items.map((item, step) => (
                <RichLine key={`${index}-${step}`} text={`${step + 1}. ${item}`} />
              ))}
            </View>
          );
        }
        if (block.kind === "callout") {
          return (
            <View key={`c-${index}`} style={styles.callout}>
              <Text style={styles.calloutText}>{block.text}</Text>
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
  const theme = useAppTheme();
  const user = props.role === "user";
  const thinking = props.thinking ?? "";
  const live = props.live === true;
  const seconds = props.thoughtSeconds ?? 0;
  const hasThinking = thinking.trim().length > 0;
  const hasBody = props.blocks.length > 0 || props.text.trim().length > 0;
  const visible = openCards ? props.cards : props.cards.slice(0, props.hiddenCount > 0 ? 4 : props.cards.length);
  const body = user || props.blocks.length === 0 ? (
    props.text.trim().length > 0 ? <Text style={[styles.body, { color: theme.ink }]}>{props.text}</Text> : null
  ) : (
    <ReplyBlocks blocks={props.blocks} />
  );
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
          <Pressable accessibilityRole="button" hitSlop={{ top: 8, bottom: 8 }} onPress={() => setOpenThinking((value) => !value)} style={[styles.capsule, { backgroundColor: theme.surfaceSubtle }]}>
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
  assistantBubble: {
    borderRadius: 16,
    borderWidth: 0.8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  capsule: { alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  capsuleText: { fontSize: 12, fontWeight: typeRole.emphasis },
  thoughtPane: { borderLeftWidth: 2, marginTop: 6, maxHeight: 160, paddingLeft: 10 },
  thought: { fontSize: 12.5, lineHeight: 19 },
  rule: { height: 0.5, marginVertical: 8 },
  blocks: { gap: 6 },
  body: {},
  bold: { fontWeight: typeRole.emphasis },
  heading: { fontWeight: typeRole.emphasis },
  callout: { backgroundColor: color.warningWash, borderRadius: radius.thumb, padding: 8 },
  calloutText: { color: color.warning, fontWeight: typeRole.emphasis },
  divider: { height: 1 },
  alert: { backgroundColor: color.warningWash, borderRadius: radius.thumb, marginTop: 8, padding: 8 },
  alertText: { color: color.warning, fontWeight: typeRole.emphasis },
  card: { borderRadius: radius.card, borderWidth: 1, marginTop: 8, minHeight: MIN_TOUCH_TARGET, padding: 10 },
  cardTitle: { fontWeight: typeRole.emphasis },
  cardAmount: {},
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  fold: { fontWeight: typeRole.emphasis },
});
