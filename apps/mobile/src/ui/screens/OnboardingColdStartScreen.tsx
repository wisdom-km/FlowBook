import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@flowbook/core";
import { Check } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { FlowTextField } from "../components/FlowTextField";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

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
        <Text style={styles.kicker}>{props.mode === "cold" ? `${step} / 2` : "公司账本"}</Text>
        <Text style={styles.title}>开始记账</Text>
        <Text style={styles.muted}>个人与公司复式账本。AI 配置留在设置里，这里先把账本建好。</Text>
        {failure !== null ? <ScreenNotice title="还没有建好账本" detail={failure.message} requestId={failure.requestId} /> : null}
        {props.mode === "cold" && step === 1 ? (
          <View style={styles.card}>
            <FlowTextField label="账本名称" value={name} onChangeText={setName} placeholder="个人账本名称" />
            <View style={styles.coins}>
              {SUPPORTED_CURRENCIES.map((item) => {
                const on = currency === item;
                return (
                  <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setCurrency(item)} style={[styles.coin, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                    <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.switchRow}>
              <Text style={styles.name}>同时开通公司账本</Text>
              <Switch value={company} onValueChange={setCompany} trackColor={{ false: color.border, true: theme.primary }} />
            </View>
            {company ? <FlowTextField label="公司账本" value={companyName} onChangeText={setCompanyName} placeholder="公司账本名称" /> : null}
            <PrimaryButton kind="personal" label="下一步" onPress={() => setStep(2)} />
          </View>
        ) : null}
        {props.mode === "cold" && step === 2 ? (
          <View style={styles.card}>
            <Pressable accessibilityRole="button" onPress={() => setStep(1)} style={styles.hit}>
              <Text style={styles.link}>上一步</Text>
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
          <View style={styles.card}>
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
            <Text style={styles.muted}>用已经导出的备份包换到这台手机。</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 28 },
  kicker: { color: color.inkMuted, fontWeight: typeRole.emphasis },
  title: { color: color.ink, fontSize: 28, fontWeight: typeRole.emphasis },
  name: { color: color.ink, flex: 1, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
  link: { color: color.personalPrimary, fontWeight: typeRole.emphasis },
  card: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, gap: 10, padding: 16 },
  coins: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  coin: { backgroundColor: color.canvas, borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: 72, paddingHorizontal: 12 },
  coinOn: { backgroundColor: color.personalWash, borderColor: color.personalPrimary },
  coinText: { color: color.personalInk },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
  bank: { alignItems: "center", borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  bankOn: { backgroundColor: color.personalWash, borderColor: color.personalPrimary },
  checkGap: { width: 18 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  restore: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, gap: 4, minHeight: MIN_TOUCH_TARGET, padding: 16 },
});
