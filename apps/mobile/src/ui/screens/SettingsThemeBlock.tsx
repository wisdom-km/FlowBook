import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import type { AppearanceState } from "../../composition/appearanceOps";
import type { ScreenFailure } from "../model/core5Models";
import { APP_THEMES } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, typeRole, type FontPreference } from "../tokens/tokens";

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
  return (
    <View>
      <Text style={[styles.section, { color: theme.inkMuted }]}>外观与主题</Text>
      <GroupedCard>
        <View style={styles.grid}>
          {APP_THEMES.map((item) => {
            const on = item.id === activeId;
            return (
              <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected: on }} onPress={() => pick(item.id)} style={styles.swatchHit}>
                <View style={[styles.swatch, { backgroundColor: item.canvas, borderColor: on ? theme.primary : theme.border, borderWidth: on ? 2 : 1 }]}>
                  <View style={[styles.dot, { backgroundColor: item.primary }]} />
                </View>
                <Text style={[styles.swatchName, { color: theme.ink }]}>{item.name}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.switchRow}>
          <View style={styles.switchCopy}>
            <Text style={[styles.name, { color: theme.ink }]}>公司账本使用独立主题</Text>
            <Text style={{ color: theme.inkMuted }}>开启后公司默认使用海盐靛青强隔离；关闭则自动跟随个人主题</Text>
          </View>
          <Switch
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
            trackColor={{ false: theme.border, true: theme.primary }}
          />
        </View>
        <ListRow onPress={() => props.onFontPrivacy("system_inter", props.privacy)}>
          <Text style={[styles.name, { color: onFont(props.font, "system_inter") ? theme.primary : theme.ink }]}>{props.font === "system_inter" ? "已选" : "选用"} 系统默认 + Inter 金融数字</Text>
        </ListRow>
        <ListRow onPress={() => props.onFontPrivacy("noto_sans_sc", props.privacy)}>
          <Text style={[styles.name, { color: onFont(props.font, "noto_sans_sc") ? theme.primary : theme.ink }]}>{props.font === "noto_sans_sc" ? "已选" : "选用"} 思源黑体 Noto Sans SC</Text>
        </ListRow>
        <View style={styles.switchRow}>
          <Text style={[styles.name, { color: theme.ink }]}>默认隐藏金额</Text>
          <Switch value={props.privacy} onValueChange={(value) => props.onFontPrivacy(props.font, value)} trackColor={{ false: theme.border, true: theme.primary }} />
        </View>
        <View style={styles.switchRow}>
          <Text style={[styles.name, { color: theme.ink }]}>生物识别锁</Text>
          <Switch value={props.biometric} onValueChange={props.onBiometric} trackColor={{ false: theme.border, true: theme.primary }} />
        </View>
      </GroupedCard>
    </View>
  );
}

function onFont(current: FontPreference, value: FontPreference): boolean {
  return current === value;
}

const styles = StyleSheet.create({
  section: { marginTop: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap", padding: 8 },
  swatchHit: { alignItems: "center", width: "20%" },
  swatch: { alignItems: "center", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
  dot: { borderRadius: 8, height: 16, width: 16 },
  swatchName: { fontSize: 10, marginTop: 4, textAlign: "center" },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: 52, paddingHorizontal: 12 },
  switchCopy: { flex: 1, paddingRight: 8 },
  name: { fontWeight: typeRole.emphasis },
});
