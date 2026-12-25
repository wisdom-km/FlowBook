import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FormatBlock } from "@flowbook/core";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, typeRole, type WorkspaceKind } from "../tokens/tokens";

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

export function AiBubble(props: AiBubbleProps) {
  const [openThinking, setOpenThinking] = useState(false);
  const [openCards, setOpenCards] = useState(false);
  const theme = useAppTheme();
  const user = props.role === "user";
  const visible = openCards ? props.cards : props.cards.slice(0, props.hiddenCount > 0 ? 4 : props.cards.length);
  const bubbleTone = user
    ? { alignSelf: "flex-end" as const, maxWidth: "82%" as const, backgroundColor: theme.wash, borderBottomRightRadius: 6 }
    : { alignSelf: "flex-start" as const, maxWidth: "92%" as const, backgroundColor: theme.card, borderColor: theme.border, borderWidth: 1, borderBottomLeftRadius: 6 };
  const assistantText = !user && props.blocks.length === 0 && props.text.trim().length > 0;
  return (
    <View style={[styles.bubble, bubbleTone]}>
      {props.thinking !== null && props.thinking.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setOpenThinking((value) => !value)} style={styles.hit}>
          <Text style={[styles.thinkingTitle, { color: theme.inkMuted }]}>{openThinking ? "收起思考" : "展开思考"}</Text>
          {openThinking ? <Text style={[styles.thinking, { color: theme.inkMuted }]}>{props.thinking}</Text> : null}
        </Pressable>
      ) : null}
      {user ? <Text style={[styles.body, { color: theme.ink }]}>{props.text}</Text> : props.blocks.length > 0 ? <ReplyBlocks blocks={props.blocks} /> : assistantText ? <Text style={[styles.body, { color: theme.ink }]}>{props.text}</Text> : null}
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
          <Text style={[styles.fold, { color: theme.primary }]}>
            {openCards ? "收起草稿" : `展开其余 ${props.hiddenCount} 张`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    marginVertical: 6,
    padding: 12,
  },
  blocks: {
    gap: 6,
  },
  body: {},
  bold: {
    fontWeight: typeRole.emphasis,
  },
  heading: {
    fontWeight: typeRole.emphasis,
  },
  callout: {
    backgroundColor: color.warningWash,
    borderRadius: radius.thumb,
    padding: 8,
  },
  calloutText: {
    color: color.warning,
    fontWeight: typeRole.emphasis,
  },
  divider: {
    height: 1,
  },
  alert: {
    backgroundColor: color.warningWash,
    borderRadius: radius.thumb,
    marginTop: 8,
    padding: 8,
  },
  alertText: {
    color: color.warning,
    fontWeight: typeRole.emphasis,
  },
  card: {
    borderRadius: radius.card,
    borderWidth: 1,
    marginTop: 8,
    minHeight: MIN_TOUCH_TARGET,
    padding: 10,
  },
  cardTitle: {
    fontWeight: typeRole.emphasis,
  },
  cardAmount: {},
  hit: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: "center",
  },
  thinkingTitle: {
    fontWeight: typeRole.emphasis,
  },
  thinking: {
    marginTop: 4,
  },
  fold: {
    fontWeight: typeRole.emphasis,
  },
});
