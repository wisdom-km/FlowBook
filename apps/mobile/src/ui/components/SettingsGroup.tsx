import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronRight, ChevronUp, type LucideIcon } from "lucide-react-native";
import { useAppTheme } from "../tokens/ThemeContext";
import { SETTINGS_BADGE, SETTINGS_BADGE_ICON_COLOR, type SettingsBadgeTone } from "../tokens/settingsPalette";
import { MIN_TOUCH_TARGET } from "../tokens/tokens";

export function SettingsSectionHeader(props: { readonly children: string }) {
  const theme = useAppTheme();
  return <Text style={[styles.header, { color: theme.inkMuted }]}>{props.children}</Text>;
}

export function SettingsSectionFooter(props: { readonly children: string }) {
  const theme = useAppTheme();
  return <Text style={[styles.footer, { color: theme.inkMuted }]}>{props.children}</Text>;
}

export function SettingsCard(props: { readonly children: ReactNode }) {
  const theme = useAppTheme();
  return <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>{props.children}</View>;
}

export function SettingsIconBadge(props: { readonly icon: LucideIcon; readonly tone: SettingsBadgeTone }) {
  const Icon = props.icon;
  return (
    <View style={[styles.badge, { backgroundColor: SETTINGS_BADGE[props.tone] }]}>
      <Icon size={16} strokeWidth={2} color={SETTINGS_BADGE_ICON_COLOR} />
    </View>
  );
}

export function SettingsInsetDivider() {
  const theme = useAppTheme();
  return <View style={[styles.divider, { backgroundColor: theme.border }]} />;
}

export function SettingsRow(props: {
  readonly icon: LucideIcon;
  readonly tone: SettingsBadgeTone;
  readonly title: string;
  readonly value?: string;
  readonly emphasizeValue?: boolean;
  readonly chevron?: "right" | "down" | "up";
  readonly right?: ReactNode;
  readonly onPress?: () => void;
}) {
  const theme = useAppTheme();
  const Glyph = props.chevron === "up" ? ChevronUp : props.chevron === "down" ? ChevronDown : props.chevron === "right" ? ChevronRight : null;
  const body = (pressed: boolean) => (
    <View style={[styles.row, { backgroundColor: pressed ? theme.wash : "transparent" }]}>
      <SettingsIconBadge icon={props.icon} tone={props.tone} />
      <Text numberOfLines={1} style={[styles.title, { color: theme.ink }]}>{props.title}</Text>
      {props.value !== undefined ? (
        <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.value, { color: props.emphasizeValue ? theme.primary : theme.inkMuted }]}>{props.value}</Text>
      ) : null}
      {props.right}
      {Glyph !== null ? <Glyph size={17} color={theme.inkSubtle} strokeWidth={2} /> : null}
    </View>
  );
  if (props.onPress === undefined) {
    return body(false);
  }
  return (
    <Pressable accessibilityRole="button" onPress={props.onPress}>
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { fontSize: 13, fontWeight: "400", marginBottom: 8, marginTop: 22, paddingHorizontal: 16 },
  footer: { fontSize: 12, fontWeight: "400", lineHeight: 17, marginTop: 6, paddingHorizontal: 16 },
  card: { borderRadius: 20, borderWidth: 0.5, overflow: "hidden" },
  badge: { alignItems: "center", borderRadius: 7, height: 28, justifyContent: "center", width: 28 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 56 },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    minHeight: Math.max(52, MIN_TOUCH_TARGET),
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  title: { flex: 1, fontSize: 16, fontWeight: "400" },
  value: { fontSize: 15, fontWeight: "400", maxWidth: 148 },
});
