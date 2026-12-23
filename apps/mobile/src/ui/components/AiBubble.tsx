import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FormatBlock } from "@flowbook/core";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme, type WorkspaceKind } from "../tokens/tokens";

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
  const parts = props.text.split("**");
  return (
    <Text style={[styles.body, props.bold ? styles.bold : null]}>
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
  return (
    <View style={styles.blocks}>
      {props.blocks.map((block, index) => {
        if (block.kind === "paragraph") {
          return <RichLine key={`p-${index}`} text={block.text} />;
        }
        if (block.kind === "heading") {
          return (
            <Text key={`h-${index}`} style={styles.heading}>
              {block.text}
            </Text>
          );
        }
        if (block.kind === "ul") {
          return (
            <View key={`u-${index}`}>
              {block.items.map((item) => (
                <Text key={item} style={styles.body}>
                  {`· ${item}`}
                </Text>
              ))}
            </View>
          );
        }
        if (block.kind === "ol") {
          return (
            <View key={`o-${index}`}>
              {block.items.map((item, step) => (
                <Text key={item} style={styles.body}>
                  {`${step + 1}. ${item}`}
                </Text>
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
        return <View key={`d-${index}`} style={styles.divider} />;
      })}
    </View>
  );
}

export function AiBubble(props: AiBubbleProps) {
  const [openThinking, setOpenThinking] = useState(false);
  const [openCards, setOpenCards] = useState(false);
  const theme = workspaceTheme(props.kind);
  const user = props.role === "user";
  const visible = openCards ? props.cards : props.cards.slice(0, props.hiddenCount > 0 ? 4 : props.cards.length);
  return (
    <View style={[styles.bubble, user ? { backgroundColor: theme.wash } : styles.assistant]}>
      {props.thinking !== null && props.thinking.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setOpenThinking((value) => !value)} style={styles.hit}>
          <Text style={styles.thinkingTitle}>{openThinking ? "收起思考" : "展开思考"}</Text>
          {openThinking ? <Text style={styles.thinking}>{props.thinking}</Text> : null}
        </Pressable>
      ) : null}
      {user ? <Text style={styles.body}>{props.text}</Text> : <ReplyBlocks blocks={props.blocks} />}
      {props.alert !== null ? (
        <View style={styles.alert}>
          <Text style={styles.alertText}>{props.alert}</Text>
        </View>
      ) : null}
      {visible.map((card) => (
        <Pressable key={card.id} accessibilityRole="button" onPress={() => props.onPressCard(card.id)} style={styles.card}>
          <Text style={styles.cardTitle}>{card.title}</Text>
          <Text style={styles.cardAmount}>{card.amountLabel}</Text>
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
    borderRadius: radius.bubble,
    marginVertical: 6,
    padding: 12,
  },
  assistant: {
    backgroundColor: color.surface,
    borderColor: color.border,
    borderWidth: 1,
  },
  blocks: {
    gap: 6,
  },
  body: {
    color: color.ink,
  },
  bold: {
    fontWeight: typeRole.emphasis,
  },
  heading: {
    color: color.ink,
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
    backgroundColor: color.border,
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
    borderColor: color.border,
    borderRadius: radius.card,
    borderWidth: 1,
    marginTop: 8,
    minHeight: MIN_TOUCH_TARGET,
    padding: 10,
  },
  cardTitle: {
    color: color.ink,
    fontWeight: typeRole.emphasis,
  },
  cardAmount: {
    color: color.inkMuted,
  },
  hit: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: "center",
  },
  thinkingTitle: {
    color: color.inkMuted,
    fontWeight: typeRole.emphasis,
  },
  thinking: {
    color: color.inkMuted,
    marginTop: 4,
  },
  fold: {
    fontWeight: typeRole.emphasis,
  },
});
