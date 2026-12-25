import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { FlowTextField } from "../components/FlowTextField";
import { GroupedCard } from "../components/GroupedCard";
import { SegmentedControl } from "../components/SegmentedControl";
import type { ScreenFailure } from "../model/core5Models";
import type { ThinkGear } from "../../composition/appearanceOps";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, typeRole } from "../tokens/tokens";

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

export function SettingsModelBlock(props: SettingsModelBlockProps) {
  const theme = useAppTheme();
  const [chatUrl, setChatUrl] = useState("");
  const [chatModel, setChatModel] = useState("");
  const [chatKey, setChatKey] = useState("");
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
  const draft = { chatBaseUrl: chatUrl, chatModel, chatApiKey: chatKey, visionBaseUrl: visionUrl, visionModel, visionApiKey: visionKey };
  const probe = (role: "chat" | "vision") => {
    const setBusy = role === "chat" ? setChatBusy : setVisionBusy;
    const setLine = role === "chat" ? setChatProbe : setVisionProbe;
    setBusy(true);
    setLine("测试中…");
    void props.controller.testModelConnection(role, draft).then((saved) => {
      setBusy(false);
      setLine(saved.ok ? saved.message : saved.message);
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
  return (
    <View>
      <Text style={[styles.section, { color: theme.inkMuted }]}>AI 识别与助手</Text>
      <Text style={{ color: theme.inkMuted, fontSize: 12 }}>本地已开启调用频次保护；建议同时在 API 服务商后台设置消费上限。</Text>
      <GroupedCard>
        <View style={styles.pad}>
          <Fold title="对话模型" summary={chatOn ? chatModel || "已配置" : "未配置"} open={chatOpen} onToggle={() => setChatOpen((value) => !value)} />
          {chatOpen ? (
            <View style={styles.gap}>
              <FlowTextField label="接入地址" value={chatUrl} onChangeText={setChatUrl} multiline placeholder="https://" />
              <FlowTextField label="模型 ID" value={chatModel} onChangeText={setChatModel} placeholder="模型名" />
              <FlowTextField label="密钥" value={chatKey} onChangeText={setChatKey} secure={!showChatKey} placeholder={chatOn ? "已保存，留空则沿用" : "密钥"} />
              <Pressable accessibilityRole="button" onPress={() => setShowChatKey((value) => !value)} style={styles.hit}><Text style={{ color: theme.primary }}>{showChatKey ? "隐藏" : "显示"}</Text></Pressable>
              <View style={styles.actions}>
                <View style={styles.action}><SecondaryButton kind="personal" label={chatBusy ? "测试中…" : "测试连通"} disabled={chatBusy} onPress={() => probe("chat")} /></View>
                <View style={styles.action}><PrimaryButton kind="personal" label="保存" onPress={save} /></View>
              </View>
              {chatProbe !== null ? <Text selectable style={[styles.probe, { color: theme.ink }]}>{chatProbe}</Text> : null}
            </View>
          ) : null}
          <Fold title="识图模型" summary={visionOn ? visionModel || "已配置" : "未配置"} open={visionOpen} onToggle={() => setVisionOpen((value) => !value)} />
          {visionOpen ? (
            <View style={styles.gap}>
              <FlowTextField label="接入地址" value={visionUrl} onChangeText={setVisionUrl} multiline placeholder="https://" />
              <FlowTextField label="模型 ID" value={visionModel} onChangeText={setVisionModel} placeholder="模型名" />
              <FlowTextField label="密钥" value={visionKey} onChangeText={setVisionKey} secure={!showVisionKey} placeholder={visionOn ? "已保存，留空则沿用" : "密钥"} />
              <Pressable accessibilityRole="button" onPress={() => setShowVisionKey((value) => !value)} style={styles.hit}><Text style={{ color: theme.primary }}>{showVisionKey ? "隐藏" : "显示"}</Text></Pressable>
              <View style={styles.actions}>
                <View style={styles.action}><SecondaryButton kind="personal" label={visionBusy ? "测试中…" : "测试连通"} disabled={visionBusy} onPress={() => probe("vision")} /></View>
                <View style={styles.action}><PrimaryButton kind="personal" label="保存" onPress={save} /></View>
              </View>
              {visionProbe !== null ? <Text selectable style={[styles.probe, { color: theme.ink }]}>{visionProbe}</Text> : null}
            </View>
          ) : null}
          <Text style={[styles.name, { color: theme.ink }]}>AI 思考强度</Text>
          <Text style={{ color: theme.inkMuted, fontSize: 12 }}>默认最低，记账问答更快</Text>
          <SegmentedControl
            variant="card"
            options={GEARS}
            value={gear}
            onChange={(id) => {
              setGear(id);
              void props.controller.saveAppearance({ thinkGear: id }).then((saved) => {
                if (!saved.ok) {
                  props.onSaved(saved, null);
                  return;
                }
                props.onSaved(null, "已保存思考强度。");
                props.onChange();
              });
            }}
          />
        </View>
      </GroupedCard>
    </View>
  );
}

function Fold(props: { readonly title: string; readonly summary: string; readonly open: boolean; readonly onToggle: () => void }) {
  const theme = useAppTheme();
  return (
    <Pressable accessibilityRole="button" onPress={props.onToggle} style={styles.fold}>
      <View style={styles.foldCopy}>
        <Text style={[styles.name, { color: theme.ink }]}>{props.title}</Text>
        <Text style={{ color: theme.inkMuted, fontSize: 12 }}>{props.summary}</Text>
      </View>
      <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>{props.open ? "收起 ▴" : "编辑 ▾"}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 12 },
  pad: { gap: 8, padding: 12 },
  gap: { gap: 8 },
  fold: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: 52 },
  foldCopy: { flex: 1 },
  name: { fontWeight: typeRole.emphasis },
  actions: { flexDirection: "row", gap: 8 },
  action: { flex: 1 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  probe: {},
});
