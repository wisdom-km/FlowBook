import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

const PRESETS = [
  { code: "wechat-balance", name: "微信零钱" },
  { code: "alipay", name: "支付宝" },
  { code: "cmb", name: "招商银行" },
  { code: "icbc", name: "工商银行" },
  { code: "hsbc-hk", name: "HSBC HK" },
  { code: "za-bank", name: "ZA Bank" },
  { code: "chase", name: "Chase" },
] as const;

interface OnboardingColdStartScreenProps {
  readonly controller: AppController;
  readonly mode: "cold" | "company";
  readonly onDone: () => void;
  readonly onCancel?: () => void;
}

export function OnboardingColdStartScreen(props: OnboardingColdStartScreenProps) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("个人账本");
  const [company, setCompany] = useState(props.mode === "company");
  const [companyName, setCompanyName] = useState("公司账本");
  const [currency, setCurrency] = useState<CurrencyCode>("CNY");
  const [picked, setPicked] = useState<readonly string[]>(["wechat-balance", "alipay", "cmb"]);
  const [baseUrl, setBaseUrl] = useState("");
  const [modelName, setModelName] = useState("");
  const [chatKey, setChatKey] = useState("");
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const toggle = (code: string) => setPicked((value) => (value.includes(code) ? value.filter((item) => item !== code) : [...value, code]));
  const finish = async (withKey: boolean) => {
    if (props.mode === "company") {
      const added = props.controller.addCompanyBook(companyName);
      if (!added.ok) {
        setFailure(added);
        return;
      }
      props.onDone();
      return;
    }
    const started = props.controller.completeColdStart({
      personalName: name,
      baseCurrency: currency,
      companyName: company ? companyName : null,
      presetCodes: picked,
    });
    if (!started.ok) {
      setFailure(started);
      return;
    }
    const url = baseUrl.trim();
    const model = modelName.trim();
    const key = chatKey.trim();
    if (withKey && url.length > 0 && model.length > 0 && key.length > 0) {
      const saved = await props.controller.saveDualModel({
        chatBaseUrl: url,
        chatModel: model,
        chatApiKey: key,
        visionBaseUrl: url,
        visionModel: model,
        visionApiKey: key,
      });
      if (!saved.ok) {
        setFailure(saved);
        return;
      }
    }
    props.onDone();
  };
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>开始记账</Text>
      <Text style={styles.muted}>AI 驱动的个人与公司复式账本。三步都可以跳过。</Text>
      {failure !== null ? <ScreenNotice title="还没有建好账本" detail={failure.message} requestId={failure.requestId} /> : null}
      {props.mode === "cold" && step === 1 ? (
        <View style={styles.card}>
          <Text style={styles.name}>第 1 步 · 个人账本</Text>
          <TextInput value={name} onChangeText={setName} placeholder="个人账本名称" placeholderTextColor={color.inkSubtle} style={styles.input} />
          <View style={styles.row}>
            {SUPPORTED_CURRENCIES.map((item) => (
              <Pressable key={item} accessibilityRole="button" onPress={() => setCurrency(item)} style={styles.hit}>
                <Text style={styles.name}>{currency === item ? `已选 ${item}` : item}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.name}>同时开通公司账本</Text>
            <Switch value={company} onValueChange={setCompany} trackColor={{ false: color.border, true: color.personalPrimary }} />
          </View>
          {company ? <TextInput value={companyName} onChangeText={setCompanyName} placeholder="公司账本名称" placeholderTextColor={color.inkSubtle} style={styles.input} /> : null}
          <PrimaryButton kind="personal" label="下一步" onPress={() => setStep(2)} />
        </View>
      ) : null}
      {props.mode === "cold" && step === 2 ? (
        <View style={styles.card}>
          <Text style={styles.name}>第 2 步 · 首批账户</Text>
          {PRESETS.map((item) => (
            <Pressable key={item.code} accessibilityRole="button" onPress={() => toggle(item.code)} style={styles.bank}>
              <BankBadge bankPresetCode={item.code} />
              <Text style={styles.name}>{picked.includes(item.code) ? `已选 ${item.name}` : item.name}</Text>
            </Pressable>
          ))}
          <PrimaryButton kind="personal" label="下一步" onPress={() => setStep(3)} />
          <SecondaryButton kind="personal" label="跳过账户" onPress={() => { setPicked([]); setStep(3); }} />
        </View>
      ) : null}
      {props.mode === "cold" && step === 3 ? (
        <View style={styles.card}>
          <Text style={styles.name}>第 3 步 · AI 或离线</Text>
          <TextInput value={baseUrl} onChangeText={setBaseUrl} autoCapitalize="none" placeholder="可选 BaseURL" placeholderTextColor={color.inkSubtle} style={styles.input} />
          <TextInput value={modelName} onChangeText={setModelName} autoCapitalize="none" placeholder="可选 Model" placeholderTextColor={color.inkSubtle} style={styles.input} />
          <TextInput value={chatKey} onChangeText={setChatKey} autoCapitalize="none" secureTextEntry placeholder="可选 API Key" placeholderTextColor={color.inkSubtle} style={styles.input} />
          <PrimaryButton kind="personal" label="保存并进入" onPress={() => finish(true)} />
          <SecondaryButton kind="personal" label="跳过，进入离线手动模式" onPress={() => finish(false)} />
        </View>
      ) : null}
      {props.mode === "company" ? (
        <View style={styles.card}>
          <Text style={styles.name}>添加公司账本</Text>
          <TextInput value={companyName} onChangeText={setCompanyName} placeholder="公司账本名称" placeholderTextColor={color.inkSubtle} style={styles.input} />
          <PrimaryButton kind="company" label="开通公司账本" onPress={() => { void finish(false); }} />
          <SecondaryButton kind="company" label="返回" onPress={() => props.onCancel?.()} />
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          const bytes = props.controller.stagedBackupBytes();
          if (bytes === null) {
            setFailure(props.controller.localFailure("还没有可读的备份字节。"));
            return;
          }
          const restored = props.controller.restoreBackup(bytes);
          if (!restored.ok) {
            setFailure(restored);
            return;
          }
          props.onDone();
        }}
        style={styles.restore}
      >
        <Text style={styles.name}>从 .flowbook 换机恢复旧账本</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { gap: 12, padding: 16 },
  title: { color: color.ink, fontSize: 28, fontWeight: typeRole.emphasis },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
  card: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, gap: 8, padding: 12 },
  input: { color: color.ink, minHeight: MIN_TOUCH_TARGET },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 8 },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
  bank: { alignItems: "center", flexDirection: "row", gap: 8, minHeight: MIN_TOUCH_TARGET },
  restore: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
});
