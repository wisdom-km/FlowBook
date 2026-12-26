import { Pressable, StyleSheet, Text, View } from "react-native";
import { Building, EyeOff, Palette, ScanFace, Type } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import type { AppearanceState } from "../../composition/appearanceOps";
import { FlowSwitch } from "../components/FlowSwitch";
import { SettingsCard, SettingsInsetDivider, SettingsRow, SettingsSectionFooter, SettingsSectionHeader } from "../components/SettingsGroup";
import type { ScreenFailure } from "../model/core5Models";
import { APP_THEMES } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, type FontPreference } from "../tokens/tokens";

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
      <SettingsSectionHeader>外观与主题</SettingsSectionHeader>
      <SettingsCard>
        <SettingsRow icon={Palette} tone="theme" title="主题配色" value={active?.name ?? ""} emphasizeValue />
        <View style={styles.grid}>
          {APP_THEMES.map((item) => {
            const on = item.id === activeId;
            return (
              <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected: on }} onPress={() => pick(item.id)} style={styles.swatchHit}>
                <View style={[styles.swatch, { backgroundColor: item.canvas, borderColor: on ? theme.primary : theme.border, borderWidth: on ? 2.5 : 1 }]}>
                  <View style={[styles.primaryDisc, { backgroundColor: item.primary }]} />
                  <View style={[styles.dockDisc, { backgroundColor: item.dock }]} />
                </View>
                <Text numberOfLines={1} style={[styles.swatchName, { color: on ? theme.primary : theme.ink }]}>{item.name}</Text>
              </Pressable>
            );
          })}
        </View>
        <SettingsInsetDivider />
        <SettingsRow
          icon={Building}
          tone="companyTheme"
          title="公司账本独立主题"
          right={<FlowSwitch accessibilityLabel="公司账本独立主题" value={props.companyIndependentTheme} onValueChange={(value) => {
            void props.controller.saveAppearance({ companyIndependentTheme: value }).then((saved) => {
              if (!saved.ok) {
                props.onSaved(saved, null);
                return;
              }
              props.onApplied(saved);
              props.onSaved(null, "已保存主题。");
              props.onChange();
            });
          }} />}
        />
        <SettingsInsetDivider />
        <SettingsRow icon={Type} tone="font" title="字体风格" value={fontLabel} chevron="right" onPress={() => props.onFontPrivacy(props.font === "system_inter" ? "noto_sans_sc" : "system_inter", props.privacy)} />
        <SettingsInsetDivider />
        <SettingsRow icon={EyeOff} tone="privacy" title="默认隐藏金额" right={<FlowSwitch accessibilityLabel="默认隐藏金额" value={props.privacy} onValueChange={(value) => props.onFontPrivacy(props.font, value)} />} />
        <SettingsInsetDivider />
        <SettingsRow icon={ScanFace} tone="biometric" title="生物识别锁" right={<FlowSwitch accessibilityLabel="生物识别锁" value={props.biometric} onValueChange={props.onBiometric} />} />
      </SettingsCard>
      <SettingsSectionFooter>开启公司账本独立主题后，公司账本默认使用海盐靛青强隔离；关闭则自动跟随个人主题。</SettingsSectionFooter>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", paddingBottom: 14, paddingHorizontal: 12, paddingTop: 4 },
  swatchHit: { alignItems: "center", minHeight: MIN_TOUCH_TARGET, width: "20%" },
  swatch: { borderRadius: 22, height: 44, overflow: "hidden", width: 44 },
  primaryDisc: { borderRadius: 12, height: 24, left: 6, position: "absolute", top: 10, width: 24 },
  dockDisc: { borderRadius: 8, bottom: 6, height: 16, position: "absolute", right: 5, width: 16 },
  swatchName: { fontSize: 10, fontWeight: "400", marginTop: 4, textAlign: "center" },
});
