import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { color, radius, semanticTone, typeRole, type SemanticTone } from "../tokens/tokens";

interface SemanticBadgeProps {
  readonly tone: SemanticTone;
  readonly label: string;
  readonly dot?: boolean;
  readonly icon?: ReactNode;
}

export function SemanticBadge(props: SemanticBadgeProps) {
  const tone = semanticTone(props.tone);
  return (
    <View style={[styles.badge, { backgroundColor: tone.wash }]}>
      {props.dot ? <View style={[styles.dot, { backgroundColor: tone.ink }]} /> : null}
      {props.icon}
      <Text style={[styles.label, { color: tone.ink }]}>{props.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: "center",
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  dot: {
    borderRadius: radius.pill,
    height: 6,
    width: 6,
  },
  label: {
    color: color.ink,
    fontWeight: typeRole.emphasis,
  },
});
