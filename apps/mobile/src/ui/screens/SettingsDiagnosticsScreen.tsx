import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { APP_VERSION, DB_SCHEMA_VERSION } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { PrimaryButton } from "../components/FlowButtons";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, color, typeRole, type FontPreference } from "../tokens/tokens";
import { SettingsModelBlock } from "./SettingsModelBlock";
import { SettingsThemeBlock } from "./SettingsThemeBlock";

interface SettingsDiagnosticsScreenProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onChange: () => void;
  readonly onOpenImport: () => void;
  readonly onOpenCompany: () => void;
}

export function SettingsDiagnosticsScreen(props: SettingsDiagnosticsScreenProps) {
  const theme = useAppTheme();
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const [font, setFont] = useState<FontPreference>("system_inter");
  const [privacy, setPrivacy] = useState(false);
  const [biometric, setBiometric] = useState(false);
  const [personalThemeId, setPersonalThemeId] = useState("mint_teal");
  const [companyThemeId, setCompanyThemeId] = useState("sea_indigo");
  const [companyIndependentTheme, setCompanyIndependentTheme] = useState(true);
  const [logs, setLogs] = useState("");
  const [logsOpen, setLogsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([props.controller.readPreferenceStatus(), props.controller.readBiometricStatus(), props.controller.readAppearance()]).then(([pref, lock, look]) => {
      if (!live) {
        return;
      }
      setReady(true);
      if (!pref.ok) {
        setFailure(pref);
      } else {
        setFont(pref.fontPreference);
        setPrivacy(pref.privacyHidden);
      }
      if (lock.ok) {
        setBiometric(lock.enabled);
      }
      if (look.ok) {
        setPersonalThemeId(look.personalThemeId);
        setCompanyThemeId(look.companyThemeId);
        setCompanyIndependentTheme(look.companyIndependentTheme);
      }
    });
    return () => {
      live = false;
    };
  }, [props.controller]);
  const mark = (saved: { ok: true } | ScreenFailure, message: string) => {
    if (!saved.ok) {
      setNotice(null);
      setFailure(saved);
      return;
    }
    setFailure(null);
    setNotice(message);
  };
  if (!ready) {
    return <ScreenNotice title="正在读取设置" />;
  }
  const tail = logs.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).slice(-3);
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.top}>
          <View style={styles.side} />
          <Text style={[styles.title, { color: theme.ink }]}>设置</Text>
          <View style={styles.side} />
        </View>
        {failure !== null ? <ScreenNotice title="设置没有完成" detail={failure.message} requestId={failure.requestId} /> : null}
        {notice !== null ? <Text style={styles.ok}>{notice}</Text> : null}
        <SettingsThemeBlock
          controller={props.controller}
          font={font}
          privacy={privacy}
          biometric={biometric}
          personalThemeId={personalThemeId}
          companyThemeId={companyThemeId}
          companyIndependentTheme={companyIndependentTheme}
          onFontPrivacy={(nextFont, nextPrivacy) => {
            setFont(nextFont);
            setPrivacy(nextPrivacy);
            void props.controller.savePreferenceStatus({ fontPreference: nextFont, privacyHidden: nextPrivacy }).then((saved) => {
              mark(saved, "已保存偏好。");
              if (saved.ok) {
                props.onChange();
              }
            });
          }}
          onBiometric={(value) => {
            void props.controller.setBiometricEnabled(value).then((saved) => {
              if (!saved.ok) {
                setNotice(null);
                setFailure(saved);
                setBiometric(false);
                return;
              }
              setFailure(null);
              setBiometric(value);
              setNotice(saved.message);
              props.onChange();
            });
          }}
          onSaved={(next, text) => {
            setFailure(next);
            setNotice(text);
          }}
          onApplied={(saved) => {
            setPersonalThemeId(saved.personalThemeId);
            setCompanyThemeId(saved.companyThemeId);
            setCompanyIndependentTheme(saved.companyIndependentTheme);
          }}
          onChange={props.onChange}
        />
        <SettingsModelBlock controller={props.controller} onSaved={(next, text) => { setFailure(next); setNotice(text); }} onChange={props.onChange} />
        <Text style={[styles.section, { color: theme.inkMuted }]}>数据备份与恢复</Text>
        <GroupedCard>
          <ListRow onPress={() => { void props.controller.shareBackupFile().then((saved) => mark(saved, "已导出并分享备份。")); }}>
            <RowCopy title="导出并分享 .flowbook" detail="打包账本文件并交给系统分享" />
          </ListRow>
          <ListRow onPress={() => { void props.controller.restoreBackupFromFile().then((saved) => { mark(saved, "已按备份恢复账本。"); if (saved.ok) { props.onChange(); } }); }}>
            <RowCopy title="从文件恢复 .flowbook" detail="选择备份包换机恢复" />
          </ListRow>
          <ListRow onPress={props.onOpenImport}><RowCopy title="账单导入" detail="微信或支付宝账单" /></ListRow>
          <ListRow last onPress={props.onOpenCompany}><RowCopy title="添加公司账本" detail="与个人账本分开" /></ListRow>
        </GroupedCard>
        {props.controller.currentWorkspace()?.type === "company" ? (
          <GroupedCard>
            <ListRow last onPress={() => { void props.controller.importClaimFromFile().then((saved) => { mark(saved, "已导入报销包，等待审核。"); if (saved.ok) { props.onChange(); } }); }}>
              <RowCopy title="从文件导入 .flowclaim" detail="只进入当前公司账本" />
            </ListRow>
          </GroupedCard>
        ) : null}
        <Text style={[styles.section, { color: theme.inkMuted }]}>诊断日志</Text>
        <GroupedCard>
          <View style={styles.pad}>
            <PrimaryButton kind="personal" label="分享诊断日志" onPress={() => {
              void props.controller.shareLogFile().then((exported) => {
                if (!exported.ok) {
                  mark(exported, "");
                  return;
                }
                setFailure(null);
                setNotice(exported.message);
                void props.controller.exportLogs().then((shown) => {
                  if (shown.ok) {
                    setLogs(shown.text);
                    setLogsOpen(true);
                  }
                });
              });
            }} />
            <View style={[styles.hairline, { backgroundColor: theme.border }]} />
            <Pressable accessibilityRole="button" onPress={() => {
              if (logsOpen) {
                setLogsOpen(false);
                return;
              }
              if (logs.trim().length > 0) {
                setLogsOpen(true);
                return;
              }
              void props.controller.exportLogs().then((shown) => {
                if (!shown.ok) {
                  setFailure(shown);
                  setNotice(null);
                  return;
                }
                setLogs(shown.text);
                setLogsOpen(true);
              });
            }} style={styles.logToggle}>
              <Text style={[styles.name, { color: theme.ink }]}>最近 3 条日志</Text>
              <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>{logsOpen ? "收起 ▴" : "展开 ▾"}</Text>
            </Pressable>
            {logsOpen ? tail.map((line) => <Text key={line} selectable style={{ color: theme.inkMuted }}>{line}</Text>) : null}
          </View>
        </GroupedCard>
        <Text style={[styles.footer, { color: theme.inkMuted }]}>{`流记 v${APP_VERSION} · 数据库结构 v${DB_SCHEMA_VERSION}`}</Text>
      </ScrollView>
    </KeyboardSafeView>
  );
}

function RowCopy(props: { readonly title: string; readonly detail: string }) {
  const theme = useAppTheme();
  return (
    <View style={styles.rowCopy}>
      <View style={styles.rowText}>
        <Text style={[styles.name, { color: theme.ink }]}>{props.title}</Text>
        <Text style={{ color: theme.inkMuted }}>{props.detail}</Text>
      </View>
      <ChevronRight color={theme.inkSubtle} size={18} strokeWidth={ICON_STROKE} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 8, padding: 12, paddingBottom: 28 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  side: { alignItems: "center", justifyContent: "center", minHeight: 44, width: 44 },
  title: { fontSize: 18, fontWeight: typeRole.emphasis },
  section: { marginTop: 8 },
  name: { fontWeight: typeRole.emphasis },
  ok: { color: color.success, fontWeight: typeRole.emphasis },
  pad: { gap: 8, padding: 12 },
  hairline: { height: 1 },
  logToggle: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: 52 },
  rowCopy: { alignItems: "center", flexDirection: "row", gap: 8 },
  rowText: { flex: 1 },
  footer: { marginTop: 12, textAlign: "center" },
});
