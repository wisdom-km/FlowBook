import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton } from "../components/FlowButtons";
import { FlowTextField } from "../components/FlowTextField";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import type { FontPreference } from "../tokens/tokens";
import { MIN_TOUCH_TARGET, color, typeRole, workspaceTheme } from "../tokens/tokens";

interface SettingsDiagnosticsScreenProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onOpenImport: () => void;
  readonly onOpenCompany: () => void;
}

type ProbeTone = "muted" | "success" | "danger";

export function SettingsDiagnosticsScreen(props: SettingsDiagnosticsScreenProps) {
  const theme = workspaceTheme(props.controller.currentWorkspace()?.type ?? "personal");
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const [chatUrl, setChatUrl] = useState("");
  const [chatModel, setChatModel] = useState("");
  const [chatKey, setChatKey] = useState("");
  const [visionUrl, setVisionUrl] = useState("");
  const [visionModel, setVisionModel] = useState("");
  const [visionKey, setVisionKey] = useState("");
  const [chatOn, setChatOn] = useState(false);
  const [visionOn, setVisionOn] = useState(false);
  const [font, setFont] = useState<FontPreference>("system_inter");
  const [privacy, setPrivacy] = useState(false);
  const [biometric, setBiometric] = useState(false);
  const [logs, setLogs] = useState("");
  const [logId, setLogId] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [chatProbe, setChatProbe] = useState<{ text: string; tone: ProbeTone } | null>(null);
  const [visionProbe, setVisionProbe] = useState<{ text: string; tone: ProbeTone } | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [visionBusy, setVisionBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.all([props.controller.readDualModel(), props.controller.readPreferenceStatus(), props.controller.readBiometricStatus()]).then(([ai, pref, lock]) => {
      if (!live) {
        return;
      }
      setReady(true);
      if (!ai.ok) {
        setFailure(ai);
      } else {
        setChatUrl(ai.chatBaseUrl);
        setChatModel(ai.chatModel);
        setVisionUrl(ai.visionBaseUrl);
        setVisionModel(ai.visionModel);
        setChatOn(ai.chatConfigured);
        setVisionOn(ai.visionConfigured);
      }
      if (!pref.ok) {
        setFailure(pref);
      } else {
        setFont(pref.fontPreference);
        setPrivacy(pref.privacyHidden);
      }
      if (lock.ok) {
        setBiometric(lock.enabled);
      }
    });
    return () => {
      live = false;
    };
  }, [props.controller]);
  const draft = {
    chatBaseUrl: chatUrl,
    chatModel,
    chatApiKey: chatKey,
    visionBaseUrl: visionUrl,
    visionModel,
    visionApiKey: visionKey,
  };
  const saveLook = (nextFont: FontPreference, nextPrivacy: boolean) => {
    setFont(nextFont);
    setPrivacy(nextPrivacy);
    void props.controller.savePreferenceStatus({ fontPreference: nextFont, privacyHidden: nextPrivacy }).then((saved) => {
      if (!saved.ok) {
        setNotice(null);
        setFailure(saved);
        return;
      }
      setFailure(null);
      setNotice("已保存偏好。");
    });
  };
  const probe = (role: "chat" | "vision") => {
    const setBusy = role === "chat" ? setChatBusy : setVisionBusy;
    const setLine = role === "chat" ? setChatProbe : setVisionProbe;
    setBusy(true);
    setLine({ text: "测试中…", tone: "muted" });
    void props.controller.testModelConnection(role, draft).then((saved) => {
      setBusy(false);
      if (!saved.ok) {
        setLine({ text: saved.message, tone: "danger" });
        return;
      }
      setLine({ text: saved.message, tone: "success" });
    });
  };
  if (!ready) {
    return <ScreenNotice title="正在读取设置" />;
  }
  return (
    <KeyboardSafeView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>设置与诊断</Text>
        {failure !== null ? <ScreenNotice title="设置没有完成" detail={failure.message} requestId={failure.requestId} /> : null}
        {notice !== null ? <Text style={styles.ok}>{notice}</Text> : null}
        <Text style={styles.section}>AI 双模型</Text>
        <GroupedCard>
          <View style={styles.pad}>
            <FlowTextField label="对话 BaseURL" value={chatUrl} onChangeText={setChatUrl} multiline placeholder="https://" />
            <FlowTextField label="对话 Model" value={chatModel} onChangeText={setChatModel} placeholder="模型名" />
            <FlowTextField label="对话 API Key" value={chatKey} onChangeText={setChatKey} secure placeholder={chatOn ? "已保存，留空则沿用" : "密钥"} />
            <Text style={styles.flag}>{chatOn ? "对话模型已配置" : "对话模型未配置"}</Text>
            <PrimaryButton kind="personal" label={chatBusy ? "测试中…" : "测试连通"} disabled={chatBusy} onPress={() => probe("chat")} />
            <ProbeLine line={chatProbe} />
            <FlowTextField label="识图 BaseURL" value={visionUrl} onChangeText={setVisionUrl} multiline placeholder="https://" />
            <FlowTextField label="识图 Model" value={visionModel} onChangeText={setVisionModel} placeholder="模型名" />
            <FlowTextField label="识图 API Key" value={visionKey} onChangeText={setVisionKey} secure placeholder={visionOn ? "已保存，留空则沿用" : "密钥"} />
            <Text style={styles.flag}>{visionOn ? "识图模型已配置" : "识图模型未配置"}</Text>
            <PrimaryButton kind="personal" label={visionBusy ? "测试中…" : "测试连通"} disabled={visionBusy} onPress={() => probe("vision")} />
            <ProbeLine line={visionProbe} />
          </View>
        </GroupedCard>
        <View style={styles.below}>
          <PrimaryButton
            kind="personal"
            label="保存模型配置"
            onPress={() => {
              void props.controller.saveDualModel(draft).then((saved) => {
                if (!saved.ok) {
                  setNotice(null);
                  setFailure(saved);
                  return;
                }
                setFailure(null);
                setNotice("已保存模型配置。");
                setChatOn(saved.chatConfigured);
                setVisionOn(saved.visionConfigured);
                setChatKey("");
                setVisionKey("");
              });
            }}
          />
        </View>
        <Text style={styles.section}>安全与外观</Text>
        <GroupedCard>
          <View style={styles.switchRow}>
            <Text style={styles.name}>默认隐藏金额</Text>
            <Switch value={privacy} onValueChange={(value) => saveLook(font, value)} trackColor={{ false: color.border, true: theme.primary }} />
          </View>
          <ListRow onPress={() => saveLook("system_inter", privacy)}><Text style={styles.name}>{font === "system_inter" ? "已选" : "选用"} 系统默认 + Inter 金融数字</Text></ListRow>
          <ListRow onPress={() => saveLook("noto_sans_sc", privacy)}><Text style={styles.name}>{font === "noto_sans_sc" ? "已选" : "选用"} 思源黑体 Noto Sans SC</Text></ListRow>
          <View style={styles.switchRow}>
            <Text style={styles.name}>生物识别锁</Text>
            <Switch value={biometric} onValueChange={(value) => {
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
              });
            }} trackColor={{ false: color.border, true: theme.primary }} />
          </View>
        </GroupedCard>
        <Text style={styles.section}>备份与报销包</Text>
        <GroupedCard>
          <ListRow onPress={() => {
            void props.controller.shareBackupFile().then((saved) => mark(setFailure, setNotice, saved, "已导出并分享备份。"));
          }}><Text style={styles.name}>导出并分享 .flowbook</Text></ListRow>
          <ListRow onPress={() => {
            void props.controller.restoreBackupFromFile().then((saved) => mark(setFailure, setNotice, saved, "已按备份恢复账本。"));
          }}><Text style={styles.name}>从文件恢复 .flowbook</Text></ListRow>
          {props.controller.currentWorkspace()?.type === "company" ? (
            <ListRow onPress={() => {
              void props.controller.importClaimFromFile().then((saved) => mark(setFailure, setNotice, saved, "已导入报销包，等待审核。"));
            }}><Text style={styles.name}>从文件导入 .flowclaim</Text></ListRow>
          ) : null}
          <ListRow onPress={props.onOpenImport}><Text style={styles.name}>账单导入</Text></ListRow>
          <ListRow last onPress={props.onOpenCompany}><Text style={styles.name}>添加公司账本</Text></ListRow>
        </GroupedCard>
        <Text style={styles.section}>诊断日志</Text>
        <GroupedCard>
          <View style={styles.pad}>
            <Text style={styles.muted}>最近 2 天脱敏日志。不含密钥、金额、卡号或正文。</Text>
            <PrimaryButton kind="personal" label="分享诊断日志" onPress={() => {
              void props.controller.shareLogFile().then((exported) => {
                if (!exported.ok) {
                  setNotice(null);
                  setFailure(exported);
                  return;
                }
                setFailure(null);
                setNotice(exported.message);
                setLogId(exported.requestId);
                void props.controller.exportLogs().then((shown) => {
                  if (shown.ok) {
                    setLogs(shown.text);
                  }
                });
              });
            }} />
            {logId.length > 0 ? <Text selectable style={styles.name}>{logId}</Text> : null}
            {logs.length > 0 ? <Text selectable style={styles.log}>{logs}</Text> : <Text style={styles.muted}>还没有导出日志。</Text>}
          </View>
        </GroupedCard>
      </ScrollView>
    </KeyboardSafeView>
  );
}

function ProbeLine(props: { readonly line: { text: string; tone: ProbeTone } | null }) {
  if (props.line === null) {
    return null;
  }
  const tone = props.line.tone === "success" ? styles.ok : props.line.tone === "danger" ? styles.bad : styles.muted;
  return <Text selectable style={tone}>{props.line.text}</Text>;
}

function mark(setFailure: (value: ScreenFailure | null) => void, setNotice: (value: string | null) => void, saved: { ok: true } | ScreenFailure, message: string): void {
  if (!saved.ok) {
    setNotice(null);
    setFailure(saved);
    return;
  }
  setFailure(null);
  setNotice(message);
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { gap: 8, padding: 16, paddingBottom: 28 },
  title: { color: color.ink, fontSize: 28, fontWeight: typeRole.emphasis },
  section: { color: color.inkMuted, marginTop: 8 },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
  flag: { color: color.ink, fontWeight: typeRole.emphasis },
  ok: { color: color.success, fontWeight: typeRole.emphasis },
  bad: { color: color.danger, fontWeight: typeRole.emphasis },
  pad: { gap: 10, padding: 16 },
  below: { marginTop: 12 },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  log: { color: color.ink },
});
