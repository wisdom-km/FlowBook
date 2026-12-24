import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { PrimaryButton } from "../components/FlowButtons";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import type { FontPreference } from "../tokens/tokens";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme } from "../tokens/tokens";

interface SettingsDiagnosticsScreenProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onOpenImport: () => void;
  readonly onOpenCompany: () => void;
}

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
  const [logs, setLogs] = useState("");
  const [logId, setLogId] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([props.controller.readDualModel(), props.controller.readPreferenceStatus()]).then(([ai, pref]) => {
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
    });
    return () => {
      live = false;
    };
  }, [props.controller]);
  if (!ready) {
    return <ScreenNotice title="正在读取设置" />;
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.top}>
        <Text style={styles.title}>设置与诊断</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={props.onClose} style={styles.hit}>
          <Text style={{ color: theme.primary }}>返回</Text>
        </Pressable>
      </View>
      {failure !== null ? <ScreenNotice title="设置没有完成" detail={failure.message} requestId={failure.requestId} /> : null}
      {notice !== null ? <Text style={styles.flag}>{notice}</Text> : null}
      <Text style={styles.section}>AI 双模型</Text>
      <GroupedCard>
        <Field label="对话 BaseURL" value={chatUrl} onChange={setChatUrl} secret={false} />
        <Field label="对话 Model" value={chatModel} onChange={setChatModel} secret={false} />
        <Field label="对话 API Key" value={chatKey} onChange={setChatKey} secret />
        <Text style={styles.flag}>{chatOn ? "对话模型已配置" : "对话模型未配置"}</Text>
        <Field label="识图 BaseURL" value={visionUrl} onChange={setVisionUrl} secret={false} />
        <Field label="识图 Model" value={visionModel} onChange={setVisionModel} secret={false} />
        <Field label="识图 API Key" value={visionKey} onChange={setVisionKey} secret />
        <Text style={styles.flag}>{visionOn ? "识图模型已配置" : "识图模型未配置"}</Text>
        <PrimaryButton
          kind="personal"
          label="保存模型配置"
          onPress={() => {
            void props.controller.saveDualModel({
              chatBaseUrl: chatUrl,
              chatModel,
              chatApiKey: chatKey,
              visionBaseUrl: visionUrl,
              visionModel,
              visionApiKey: visionKey,
            }).then((saved) => {
              if (!markSaved(setFailure, setNotice, saved, "已保存模型配置。")) {
                return;
              }
              setChatOn(saved.chatConfigured);
              setVisionOn(saved.visionConfigured);
              setChatKey("");
              setVisionKey("");
            });
          }}
        />
      </GroupedCard>
      <Text style={styles.section}>安全与外观</Text>
      <GroupedCard>
        <View style={styles.switchRow}>
          <Text style={styles.name}>默认隐藏金额</Text>
          <Switch value={privacy} onValueChange={setPrivacy} trackColor={{ false: color.border, true: theme.primary }} />
        </View>
        <ListRow onPress={() => setFont("system_inter")}><Text style={styles.name}>{font === "system_inter" ? "已选" : "选用"} 系统默认 + Inter 金融数字</Text></ListRow>
        <ListRow onPress={() => setFont("noto_sans_sc")}><Text style={styles.name}>{font === "noto_sans_sc" ? "已选" : "选用"} 思源黑体 Noto Sans SC</Text></ListRow>
        <ListRow><Text style={styles.name}>生物识别锁</Text><Text style={styles.muted}>Phase 4C 接入真机生物识别</Text></ListRow>
        <ListRow last><Text style={styles.name}>系统分享</Text><Text style={styles.muted}>Phase 4C 接入系统分享</Text></ListRow>
        <PrimaryButton
          kind="personal"
          label="保存偏好"
          onPress={() => {
            void props.controller.savePreferenceStatus({ fontPreference: font, privacyHidden: privacy }).then((saved) => {
              markSaved(setFailure, setNotice, saved, "已保存偏好。");
            });
          }}
        />
      </GroupedCard>
      <Text style={styles.section}>备份与报销包</Text>
      <GroupedCard>
        <ListRow onPress={() => {
          const packed = props.controller.exportBackup();
          markSaved(setFailure, setNotice, packed, "已导出备份。");
        }}><Text style={styles.name}>导出 .flowbook 瘦身备份</Text></ListRow>
        <ListRow onPress={() => {
          const bytes = props.controller.stagedBackupBytes();
          if (bytes === null) {
            setNotice(null);
            setFailure(props.controller.localFailure("还没有可读的备份字节。"));
            return;
          }
          const restored = props.controller.restoreBackup(bytes);
          markSaved(setFailure, setNotice, restored, "已按备份恢复账本。");
        }}><Text style={styles.name}>按魔数恢复 .flowbook</Text></ListRow>
        {props.controller.currentWorkspace()?.type === "company" ? (
          <ListRow onPress={() => {
            const imported = props.controller.importStagedClaim();
            markSaved(setFailure, setNotice, imported, "已导入报销包，等待审核。");
          }}><Text style={styles.name}>导入 .flowclaim</Text></ListRow>
        ) : null}
        <ListRow onPress={props.onOpenImport}><Text style={styles.name}>账单导入</Text></ListRow>
        <ListRow last onPress={props.onOpenCompany}><Text style={styles.name}>添加公司账本</Text></ListRow>
      </GroupedCard>
      <Text style={styles.section}>诊断日志</Text>
      <GroupedCard>
        <Text style={styles.muted}>最近 2 天脱敏日志。不含密钥、金额、卡号或正文。</Text>
        <PrimaryButton
          kind="personal"
          label="查看并导出日志"
          onPress={() => {
            void props.controller.exportLogs().then((exported) => {
              if (!exported.ok) {
                setFailure(exported);
                return;
              }
              setLogs(exported.text);
              setLogId(exported.requestId);
            });
          }}
        />
        {logId.length > 0 ? <Text selectable style={styles.name}>{logId}</Text> : null}
        {logs.length > 0 ? <Text selectable style={styles.log}>{logs}</Text> : <Text style={styles.muted}>还没有导出日志。</Text>}
      </GroupedCard>
    </ScrollView>
  );
}

function markSaved<T extends { readonly ok: true }>(
  setFailure: (value: ScreenFailure | null) => void,
  setNotice: (value: string | null) => void,
  saved: T | ScreenFailure,
  message: string,
): saved is T {
  if (!saved.ok) {
    setNotice(null);
    setFailure(saved);
    return false;
  }
  setFailure(null);
  setNotice(message);
  return true;
}

function Field(props: { readonly label: string; readonly value: string; readonly onChange: (value: string) => void; readonly secret: boolean }) {
  return (
    <View>
      <Text style={styles.muted}>{props.label}</Text>
      <TextInput value={props.value} onChangeText={props.onChange} secureTextEntry={props.secret} autoCapitalize="none" placeholderTextColor={color.inkSubtle} style={styles.input} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { gap: 8, padding: 16 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  title: { color: color.ink, fontSize: 22, fontWeight: typeRole.emphasis },
  section: { color: color.inkMuted, marginTop: 8 },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted, paddingHorizontal: 12 },
  flag: { color: color.success, fontWeight: typeRole.emphasis, padding: 12 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  input: { color: color.ink, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  log: { color: color.ink, padding: 12 },
});
