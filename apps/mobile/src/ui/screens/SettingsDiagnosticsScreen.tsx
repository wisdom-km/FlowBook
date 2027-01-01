import { MainResetPanel } from "./MainResetPanel";
import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { Briefcase, Download, FileInput, FileSpreadsheet, FileText, Share2, Upload } from "lucide-react-native";
import { APP_VERSION, DB_SCHEMA_VERSION } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { SettingsCard, SettingsInsetDivider, SettingsRow, SettingsSectionHeader } from "../components/SettingsGroup";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import type { FontPreference } from "../tokens/tokens";
import { SettingsModelBlock } from "./SettingsModelBlock";
import { TestSpacePanel, type TestSpaceActions } from "./TestSpacePanel";
import { SettingsThemeBlock } from "./SettingsThemeBlock";

interface SettingsDiagnosticsScreenProps {
  readonly testSpace?: TestSpaceActions;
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
  const [restoreRevision, setRestoreRevision] = useState(0);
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
  }, [props.controller, restoreRevision]);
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
  const company = props.controller.currentWorkspace()?.type === "company";
  const tail = logs.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).slice(-3);
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScreenTopBar title="设置" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {failure !== null ? <ScreenNotice title="设置没有完成" detail={failure.message} requestId={failure.requestId} /> : null}
        {notice !== null ? <Text style={[styles.notice, { backgroundColor: theme.wash, color: theme.primary }]}>{notice}</Text> : null}
        {props.testSpace && <>
          <SettingsSectionHeader>隔离测试空间</SettingsSectionHeader>
          <TestSpacePanel actions={props.testSpace} workspaceId={props.controller.currentWorkspace()?.id}
            kind={company ? "company" : "personal"} onChange={props.onChange} />
        </>}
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
        {props.testSpace?.mode !== "test" && <>
        <SettingsModelBlock controller={props.controller} onSaved={(next, text) => { setFailure(next); setNotice(text); }} onChange={props.onChange} />
        <SettingsSectionHeader>数据备份与恢复</SettingsSectionHeader>
        <SettingsCard>
          <SettingsRow icon={Upload} tone="backupExport" title="导出并分享 .flowbook" chevron="right" onPress={() => { void props.controller.shareBackupFile().then((saved) => mark(saved, "已导出并分享备份。")); }} />
          <SettingsInsetDivider />
          <SettingsRow icon={Download} tone="backupRestore" title="从文件恢复 .flowbook" chevron="right"
            onPress={() => Alert.alert("从备份恢复正式账本？",
              "选取有效文件后会替换当前个人和公司账本。请先导出当前账本，并确认备份来源。测试空间不受影响。", [
                { text:"取消", style:"cancel" },
                { text:"选择备份并恢复", style:"destructive", onPress:() => {
                  void props.controller.restoreBackupFromFile().then(saved => {
                    mark(saved, "已按备份恢复账本。");
                    if (saved.ok) {
                      setRestoreRevision(value => value + 1);
                      props.onChange();
                    }
                    Alert.alert(saved.ok ? "账本已恢复" : "未完成恢复", saved.message);
                  }).catch(() => Alert.alert("未完成恢复","请核对文件权限和存储空间，再检查账本。"));
                } },
              ])} />
          <SettingsInsetDivider />
          <SettingsRow icon={FileSpreadsheet} tone="billImport" title="账单导入" value="微信 / 支付宝" chevron="right" onPress={props.onOpenImport} />
          <SettingsInsetDivider />
          <SettingsRow icon={Briefcase} tone="addCompany" title="添加公司账本" value="独立账本" chevron="right" onPress={props.onOpenCompany} />
          {company ? <SettingsInsetDivider /> : null}
          {company ? <SettingsRow icon={FileInput} tone="claimImport" title="导入报销包 .flowclaim" chevron="right" onPress={() => { void props.controller.importClaimFromFile().then((saved) => { mark(saved, "已导入报销包，等待审核。"); if (saved.ok) { props.onChange(); } }); }} /> : null}
        </SettingsCard>
        </>}
        <SettingsSectionHeader>诊断日志</SettingsSectionHeader>
        <SettingsCard>
          <SettingsRow icon={Share2} tone="logShare" title="分享诊断日志" chevron="right" onPress={() => {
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
          <SettingsInsetDivider />
          <SettingsRow icon={FileText} tone="logPreview" title="最近 3 条日志" value={logsOpen ? "收起" : "展开"} chevron={logsOpen ? "up" : "down"} onPress={() => {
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
          }} />
          {logsOpen ? (
            <View style={[styles.logs, { backgroundColor: theme.surfaceSubtle }]}>
              {tail.length === 0 ? <Text style={{ color: theme.inkMuted }}>暂无诊断日志</Text> : tail.map((line) => <Text key={line} selectable style={{ color: theme.inkMuted }}>{line}</Text>)}
            </View>
          ) : null}
        </SettingsCard>
        {props.testSpace?.mode === "main" && <MainResetPanel controller={props.controller} restart={props.testSpace.afterReset} />}
        <Text style={[styles.version, { color: theme.inkSubtle }]}>{`流记 v${APP_VERSION} · 数据库结构 v${DB_SCHEMA_VERSION}`}</Text>
      </ScrollView>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: 32, paddingHorizontal: 16 },
  notice: { borderRadius: 12, fontWeight: "400", marginTop: 8, overflow: "hidden", paddingHorizontal: 14, paddingVertical: 10 },
  logs: { borderRadius: 12, marginBottom: 12, marginHorizontal: 16, padding: 12 },
  version: { fontSize: 12, fontWeight: "400", marginTop: 20, textAlign: "center" },
});
