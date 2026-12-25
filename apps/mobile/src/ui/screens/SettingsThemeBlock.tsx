import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { FlowSwitch } from "../components/FlowSwitch";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import type { AppearanceState } from "../../composition/appearanceOps";
import type { ScreenFailure } from "../model/core5Models";
import { APP_THEMES } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, typeRole, type FontPreference } from "../tokens/tokens";

interface SettingsThemeBlockProps {
  readonly controller: AppController;
  readonly font: FontPreference;
  readonly privacy: boolean;
  readonly biometric: boolean;
  readonly personalThemeId: string;
  readonly companyThemeId: string;
  readonly companyIndependentTheme: boolean;
  readonly onFontPrivacy: (font: FontPreference, privacy: boolean) => void;
  readonly onBiometric: (value: boolean) => void;
  readonly onSaved: (value: ScreenFailure | null, notice: string | null) => void;
  readonly onApplied: (saved: AppearanceState) => void;
  readonly onChange: () => void;
}

export function SettingsThemeBlock(props: SettingsThemeBlockProps) {
  const theme = useAppTheme();
  const company = props.controller.currentWorkspace()?.type === "company";
  const activeId = company && props.companyIndependentTheme ? props.companyThemeId : props.personalThemeId;
  const active = APP_THEMES.find((item) => item.id === activeId);
  const pick = (id: string) => {
    const patch = company && props.companyIndependentTheme ? { companyThemeId: id } : { personalThemeId: id };
    void props.controller.saveAppearance(patch).then((saved) => {
      if (!saved.ok) {
        props.onSaved(saved, null);
        return;
      }
      props.onApplied(saved);
      props.onSaved(null, "已保存主题。");
      props.onChange();
    });
  };
  const fontLabel = props.font === "system_inter" ? "系统默认 + Inter" : "思源黑体";
  return (
    <View>
      <Text style={[styles.section, { color: theme.inkMuted }]}>外观与主题</Text>
      <GroupedCard>
        <View style={styles.themeHead}>
          <Text style={[styles.name, styles.grow, { color: theme.ink }]}>主题配色</Text>
          <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>{active?.name ?? ""}</Text>
        </View>
        <View style={styles.grid}>
          {APP_THEMES.map((item) => {
            const on = item.id === activeId;
            return (
              <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected: on }} onPress={() => pick(item.id)} style={styles.swatchHit}>
                <View style={[styles.swatch, { backgroundColor: item.canvas, borderColor: on ? theme.primary : theme.border, borderWidth: on ? 2.5 : 1 }]}>
                  <View style={[styles.primaryDisc, { backgroundColor: item.primary }]} />
                  <View style={[styles.dockDisc, { backgroundColor: item.dock }]} />
                </View>
                <Text style={[styles.swatchName, { color: on ? theme.primary : theme.ink }, on ? styles.name : null]}>{item.name}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.switchRow}>
          <View style={styles.switchCopy}>
            <Text style={[styles.name, { color: theme.ink }]}>公司账本使用独立主题</Text>
            <Text style={{ color: theme.inkMuted }}>开启后公司默认使用海盐靛青强隔离；关闭则自动跟随个人主题</Text>
          </View>
          <FlowSwitch
            value={props.companyIndependentTheme}
            onValueChange={(value) => {
              void props.controller.saveAppearance({ companyIndependentTheme: value }).then((saved) => {
                if (!saved.ok) {
                  props.onSaved(saved, null);
                  return;
                }
                props.onApplied(saved);
                props.onSaved(null, "已保存主题。");
                props.onChange();
              });
            }}
          />
        </View>
        <ListRow onPress={() => props.onFontPrivacy(props.font === "system_inter" ? "noto_sans_sc" : "system_inter", props.privacy)}>
          <View style={styles.fontRow}>
            <Text style={[styles.name, styles.grow, { color: theme.ink }]}>字体风格</Text>
            <Text style={{ color: theme.inkMuted }}>{fontLabel}</Text>
            <ChevronRight color={theme.inkSubtle} size={18} strokeWidth={ICON_STROKE} />
          </View>
        </ListRow>
        <View style={styles.switchRow}>
          <Text style={[styles.name, { color: theme.ink }]}>默认隐藏金额</Text>
          <FlowSwitch value={props.privacy} onValueChange={(value) => props.onFontPrivacy(props.font, value)} />
        </View>
        <View style={styles.switchRow}>
          <Text style={[styles.name, { color: theme.ink }]}>生物识别锁</Text>
          <FlowSwitch value={props.biometric} onValueChange={props.onBiometric} />
        </View>
      </GroupedCard>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 8 },
  themeHead: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingTop: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", padding: 8 },
  swatchHit: { alignItems: "center", width: "20%" },
  swatch: { borderRadius: 22, height: 44, overflow: "hidden", width: 44 },
  primaryDisc: { borderRadius: 12, height: 24, left: 6, position: "absolute", top: 10, width: 24 },
  dockDisc: { borderRadius: 8, bottom: 6, height: 16, position: "absolute", right: 5, width: 16 },
  swatchName: { fontSize: 10, marginTop: 4, textAlign: "center" },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: 52, paddingHorizontal: 12 },
  switchCopy: { flex: 1, paddingRight: 8 },
  fontRow: { alignItems: "center", flexDirection: "row", gap: 6 },
  name: { fontWeight: typeRole.emphasis },
  grow: { flex: 1 },
});
