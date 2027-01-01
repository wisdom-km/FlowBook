import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@flowbook/core";
import { Check } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { FlowSwitch } from "../components/FlowSwitch";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { FlowTextField } from "../components/FlowTextField";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";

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
  const theme = useAppTheme();
  const [step, setStep] = useState(1);
  const [name, setName] = useState("个人账本");
  const [company, setCompany] = useState(props.mode === "company");
  const [companyName, setCompanyName] = useState("公司账本");
  const [currency, setCurrency] = useState<CurrencyCode>("CNY");
  const [picked, setPicked] = useState<readonly string[]>(["wechat-balance", "alipay", "cmb"]);
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const toggle = (code: string) => setPicked((value) => (value.includes(code) ? value.filter((item) => item !== code) : [...value, code]));
  const finish = (presetCodes: readonly string[]) => {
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
      presetCodes,
    });
    if (!started.ok) {
      setFailure(started);
      return;
    }
    props.onDone();
  };
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.kicker, { color: theme.inkMuted }]}>{props.mode === "cold" ? `${step} / 2` : "公司账本"}</Text>
        <Text style={[styles.title, { color: theme.ink }]}>开始记账</Text>
        <Text style={[styles.muted, { color: theme.inkMuted }]}>个人与公司复式账本。AI 配置留在设置里，这里先把账本建好。</Text>
        {failure !== null ? <ScreenNotice title="还没有建好账本" detail={failure.message} requestId={failure.requestId} /> : null}
        {props.mode === "cold" && step === 1 ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <FlowTextField label="账本名称" value={name} onChangeText={setName} placeholder="个人账本名称" />
            <Text style={{color:theme.inkMuted}}>账本主币种</Text>
            <View style={styles.coins}>
              {SUPPORTED_CURRENCIES.map((item) => {
                const on = currency === item;
                return (
                  <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setCurrency(item)} style={[styles.coin, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                    <Text style={[styles.coinLabel, { color: on ? theme.onPrimary : theme.ink }]}>{item}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.switchRow}>
              <Text style={[styles.name, { color: theme.ink }]}>同时开通公司账本</Text>
              <FlowSwitch value={company} onValueChange={setCompany} />
            </View>
            {company ? <FlowTextField label="公司账本" value={companyName} onChangeText={setCompanyName} placeholder="公司账本名称" /> : null}
            <PrimaryButton kind="personal" label="下一步" onPress={() => setStep(2)} />
          </View>
        ) : null}
        {props.mode === "cold" && step === 2 ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Pressable accessibilityRole="button" onPress={() => setStep(1)} style={styles.hit}>
              <Text style={[styles.link, { color: theme.primary }]}>上一步</Text>
            </Pressable>
            {PRESETS.map((item) => {
              const on = picked.includes(item.code);
              return (
                <Pressable key={item.code} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => toggle(item.code)} style={[styles.bank, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                  <BankBadge bankPresetCode={item.code} />
                  <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item.name}</Text>
                  {on ? <Check color={theme.onPrimary} size={18} strokeWidth={ICON_STROKE} /> : <View style={styles.checkGap} />}
                </Pressable>
              );
            })}
            <PrimaryButton kind="personal" label="完成并开始记账" onPress={() => finish(picked)} />
            <SecondaryButton kind="personal" label="跳过，直接进入" onPress={() => finish([])} />
          </View>
        ) : null}
        {props.mode === "company" ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <FlowTextField label="公司账本" value={companyName} onChangeText={setCompanyName} placeholder="公司账本名称" />
            <PrimaryButton kind="company" label="开通公司账本" onPress={() => finish([])} />
          </View>
        ) : null}
        {props.mode === "cold" ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void props.controller.restoreBackupFromFile().then((restored) => {
                if (!restored.ok) {
                  setFailure(restored);
                  return;
                }
                props.onDone();
              });
            }}
            style={[styles.restore, { backgroundColor: theme.card, borderColor: theme.border }]}
          >
            <Text style={[styles.name, { color: theme.ink }]}>从 .flowbook 恢复旧账本</Text>
            <Text style={[styles.muted, { color: theme.inkMuted }]}>用已经导出的备份包换到这台手机。</Text>
          </Pressable>
        ) : null}
        {props.mode === "cold" && props.controller.hasMainRecovery() && <SecondaryButton kind="personal"
          label="恢复上次清空前的正式账本" onPress={() => Alert.alert("恢复清空前的备份？","将恢复个人及公司账本和已备份的聊天。",[
            {text:"取消",style:"cancel"},{text:"确认恢复", onPress:()=>{
              const result=props.controller.recoverMainReset();
              if(result.ok) props.onDone();
              else setFailure(result);
            }}
          ])} />}
      </ScrollView>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 12, padding: 12, paddingBottom: 28 },
  kicker: { fontWeight: typeRole.emphasis },
  title: { fontSize: 28, fontWeight: typeRole.emphasis },
  name: { flex: 1, fontWeight: typeRole.emphasis },
  muted: {},
  link: { fontWeight: typeRole.emphasis },
  card: { borderRadius: radius.card, borderWidth: 1, gap: 10, padding: 12 },
  coins: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  coinLabel: { textAlign: "center", fontWeight: typeRole.emphasis },
  coin: { alignItems: "center", flexBasis: "30%", flexGrow: 0, paddingVertical: 8, borderRadius: radius.thumb, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: 72, paddingHorizontal: 12 },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
  bank: { alignItems: "center", borderRadius: radius.thumb, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  checkGap: { width: 18 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  restore: { borderRadius: radius.thumb, borderWidth: 1, gap: 4, minHeight: MIN_TOUCH_TARGET, padding: 12 },
});
