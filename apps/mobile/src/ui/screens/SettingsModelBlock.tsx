import { supportsArkKimiLowReasoning } from "@flowbook/core";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MessageSquare, ScanLine, Sparkles } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import type { ThinkGear } from "../../composition/appearanceOps";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { FlowTextField } from "../components/FlowTextField";
import { SettingsCard, SettingsInsetDivider, SettingsRow, SettingsSectionFooter, SettingsSectionHeader } from "../components/SettingsGroup";
import { SegmentedControl } from "../components/SegmentedControl";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET } from "../tokens/tokens";

interface SettingsModelBlockProps {
  readonly controller: AppController;
  readonly onSaved: (value: ScreenFailure | null, notice: string | null) => void;
  readonly onChange: () => void;
}

const GEARS: readonly { id: ThinkGear; label: string }[] = [
  { id: "low", label: "最低" },
  { id: "mid", label: "中档" },
  { id: "high", label: "高档" },
];
const TOOL_MODES = [{ id: "off", label: "关闭" }, { id: "native", label: "原生工具" }, { id: "json", label: "JSON" }, { id: "json-stream", label: "流式 JSON" }] as const;

export function SettingsModelBlock(props: SettingsModelBlockProps) {
  const theme = useAppTheme();
  const [chatUrl, setChatUrl] = useState("");
  const [chatModel, setChatModel] = useState("");
  const [chatKey, setChatKey] = useState("");
  const [assistantToolMode, setAssistantToolMode] = useState<"off" | "native" | "json" | "json-stream">("off");
  const [assistantToolReasoning, setAssistantToolReasoning] = useState<"default" | "low">("default");
  const [visionUrl, setVisionUrl] = useState("");
  const [visionModel, setVisionModel] = useState("");
  const [visionKey, setVisionKey] = useState("");
  const [chatOn, setChatOn] = useState(false);
  const [visionOn, setVisionOn] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [visionOpen, setVisionOpen] = useState(true);
  const [gear, setGear] = useState<ThinkGear>("low");
  const [showChatKey, setShowChatKey] = useState(false);
  const [showVisionKey, setShowVisionKey] = useState(false);
  const [chatProbe, setChatProbe] = useState<string | null>(null);
  const [visionProbe, setVisionProbe] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [visionBusy, setVisionBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.all([props.controller.readDualModel(), props.controller.readAppearance()]).then(([ai, look]) => {
      if (!live) {
        return;
      }
      if (ai.ok) {
        setChatUrl(ai.chatBaseUrl);
        setChatModel(ai.chatModel);
        setAssistantToolMode(ai.assistantToolMode ?? "off");
        setAssistantToolReasoning(ai.assistantToolReasoning ?? "default");
        setVisionUrl(ai.visionBaseUrl);
        setVisionModel(ai.visionModel);
        setChatOn(ai.chatConfigured);
        setVisionOn(ai.visionConfigured);
        setChatOpen(!ai.chatConfigured);
        setVisionOpen(!ai.visionConfigured);
      } else {
        props.onSaved(ai, null);
      }
      if (look.ok) {
        setGear(look.thinkGear);
      }
    });
    return () => {
      live = false;
    };
  }, [props.controller]);
  const arkKimiStream = supportsArkKimiLowReasoning({ baseUrl: chatUrl.trim(), model: chatModel.trim(), assistantToolMode });
  const draft = { chatBaseUrl: chatUrl, chatModel, chatApiKey: chatKey, assistantToolMode, assistantToolReasoning,
    visionBaseUrl: visionUrl, visionModel, visionApiKey: visionKey };
  const probe = (role: "chat" | "vision") => {
    const setBusy = role === "chat" ? setChatBusy : setVisionBusy;
    const setLine = role === "chat" ? setChatProbe : setVisionProbe;
    setBusy(true);
    setLine("测试中…");
    void props.controller.testModelConnection(role, draft).then((saved) => {
      setBusy(false);
      setLine(saved.message);
    });
  };
  const save = () => {
    void props.controller.saveDualModel(draft).then((saved) => {
      if (!saved.ok) {
        props.onSaved(saved, null);
        return;
      }
      props.onSaved(null, "已保存模型配置。");
      setChatOn(saved.chatConfigured);
      setVisionOn(saved.visionConfigured);
      setChatKey("");
      setVisionKey("");
      setChatOpen(false);
      setVisionOpen(false);
    });
  };
  const panel = {
    backgroundColor: theme.surfaceSubtle,
    borderRadius: 14,
    gap: 8,
    marginBottom: 12,
    marginHorizontal: 14,
    padding: 12,
  } as const;
  return (
    <View>
      <SettingsSectionHeader>AI 识别与助手</SettingsSectionHeader>
      <SettingsCard>
        <SettingsRow icon={MessageSquare} tone="chatModel" title="对话模型" value={chatOn ? (chatModel || "已配置") : "未配置"} chevron={chatOpen ? "up" : "down"} onPress={() => setChatOpen((value) => !value)} />
        {chatOpen ? (
          <View style={panel}>
            <FlowTextField label="接入地址" value={chatUrl} onChangeText={setChatUrl} multiline placeholder="https://" />
            <FlowTextField label="模型 ID" value={chatModel} onChangeText={setChatModel} placeholder="模型名" />
            <Text style={{ color: theme.ink }}>个人助手工具通道</Text>
            <SegmentedControl options={TOOL_MODES} value={assistantToolMode} onChange={setAssistantToolMode} itemMinHeight={MIN_TOUCH_TARGET} />
            {assistantToolMode !== "off" && <Text style={{ color: theme.inkMuted }}>保存后，个人对话会将脱敏文本发给所配置的模型。服务商支持时可选原生工具。流式 JSON 需要服务商支持流式返回。</Text>}
            {arkKimiStream && <>
              <Text style={{ color: theme.ink }}>Kimi 流式工具推理</Text>
              <SegmentedControl options={[{ id: "default", label: "服务默认" }, { id: "low", label: "低（保留思考）" }]}
                value={assistantToolReasoning} onChange={setAssistantToolReasoning} itemMinHeight={MIN_TOUCH_TARGET} />
            </>}
            <FlowTextField label="密钥" value={chatKey} onChangeText={setChatKey} secure={!showChatKey} placeholder={chatOn ? "已保存，留空则沿用" : "密钥"} />
            <Pressable accessibilityRole="button" onPress={() => setShowChatKey((value) => !value)} style={styles.hit}><Text style={{ color: theme.primary }}>{showChatKey ? "隐藏" : "显示"}</Text></Pressable>
            <View style={styles.actions}>
              <View style={styles.action}><SecondaryButton kind="personal" label={chatBusy ? "测试中…" : "测试连通"} disabled={chatBusy} onPress={() => probe("chat")} /></View>
              <View style={styles.action}><PrimaryButton kind="personal" label="保存" onPress={save} /></View>
            </View>
            {chatProbe !== null ? <Text selectable style={{ color: theme.ink }}>{chatProbe}</Text> : null}
          </View>
        ) : null}
        <SettingsInsetDivider />
        <SettingsRow icon={ScanLine} tone="visionModel" title="识图模型" value={visionOn ? (visionModel || "已配置") : "未配置"} chevron={visionOpen ? "up" : "down"} onPress={() => setVisionOpen((value) => !value)} />
        {visionOpen ? (
          <View style={panel}>
            <FlowTextField label="接入地址" value={visionUrl} onChangeText={setVisionUrl} multiline placeholder="https://" />
            <FlowTextField label="模型 ID" value={visionModel} onChangeText={setVisionModel} placeholder="模型名" />
            <FlowTextField label="密钥" value={visionKey} onChangeText={setVisionKey} secure={!showVisionKey} placeholder={visionOn ? "已保存，留空则沿用" : "密钥"} />
            <Pressable accessibilityRole="button" onPress={() => setShowVisionKey((value) => !value)} style={styles.hit}><Text style={{ color: theme.primary }}>{showVisionKey ? "隐藏" : "显示"}</Text></Pressable>
            <View style={styles.actions}>
              <View style={styles.action}><SecondaryButton kind="personal" label={visionBusy ? "测试中…" : "测试连通"} disabled={visionBusy} onPress={() => probe("vision")} /></View>
              <View style={styles.action}><PrimaryButton kind="personal" label="保存" onPress={save} /></View>
            </View>
            {visionProbe !== null ? <Text selectable style={{ color: theme.ink }}>{visionProbe}</Text> : null}
          </View>
        ) : null}
        <SettingsInsetDivider />
        <SettingsRow icon={Sparkles} tone="thinking" title="AI 思考强度" />
        <View style={styles.gears}>
          <SegmentedControl variant="card" options={GEARS} value={gear} onChange={(id) => {
            setGear(id);
            void props.controller.saveAppearance({ thinkGear: id }).then((saved) => {
              if (!saved.ok) {
                props.onSaved(saved, null);
                return;
              }
              props.onSaved(null, "已保存思考强度。");
              props.onChange();
            });
          }} />
        </View>
      </SettingsCard>
      <SettingsSectionFooter>默认最低思考强度，记账问答更快。本地已开启调用频次保护，建议同时在 API 服务商后台设置消费上限。</SettingsSectionFooter>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: 8 },
  action: { flex: 1 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  gears: { paddingBottom: 14, paddingHorizontal: 16 },
});
