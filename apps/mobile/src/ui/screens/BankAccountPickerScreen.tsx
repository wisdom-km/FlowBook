import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { SUPPORTED_CURRENCIES, type CurrencyCode, type GroupKind } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { PrimaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

const REGIONS = [
  { id: "all", label: "全部" },
  { id: "CN", label: "国内" },
  { id: "HK", label: "港卡" },
  { id: "US", label: "美卡" },
  { id: "GLOBAL", label: "全球" },
] as const;

const GROUPS: readonly { id: GroupKind; label: string }[] = [
  { id: "liquid", label: "流动" },
  { id: "valuation", label: "估值" },
  { id: "receivable", label: "应收" },
  { id: "liability", label: "负债" },
];

interface BankAccountPickerScreenProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

export function BankAccountPickerScreen(props: BankAccountPickerScreenProps) {
  const theme = useAppTheme();
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<(typeof REGIONS)[number]["id"]>("all");
  const [name, setName] = useState("");
  const [last4, setLast4] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("CNY");
  const [groupKind, setGroupKind] = useState<GroupKind>("liquid");
  const [opening, setOpening] = useState("");
  const [net, setNet] = useState(true);
  const [presetCode, setPresetCode] = useState<string | null>(null);
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const banks = props.controller.searchBanks(query, region);
  const field = [styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }];
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={[styles.title, { color: theme.ink }]}>选择银行或账户</Text>
      {failure !== null ? <ScreenNotice title="账户没有保存" detail={failure.message} requestId={failure.requestId} /> : null}
      <TextInput value={query} onChangeText={setQuery} placeholder="搜索国内银行、港卡、美卡或钱包" placeholderTextColor={theme.inkSubtle} style={field} />
      <View style={styles.row}>
        {REGIONS.map((item) => {
          const on = region === item.id;
          return (
            <Pressable key={item.id} accessibilityRole="button" onPress={() => setRegion(item.id)} style={[styles.pill, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
              <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {banks.length === 0 ? <ScreenNotice title="没有匹配的银行" detail="可以在下面自定义账户名称。" /> : null}
      {banks.map((item) => {
        const on = presetCode === item.code;
        return (
          <Pressable
            key={item.code}
            accessibilityRole="button"
            onPress={() => {
              setPresetCode(item.code);
              setName(item.name);
              setCurrency(item.currency);
              setGroupKind(item.groupKind);
            }}
            style={[styles.bank, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}
          >
            <BankBadge bankPresetCode={item.code} />
            <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item.name}</Text>
          </Pressable>
        );
      })}
      <Text style={[styles.section, { color: theme.ink }]}>自定义账户</Text>
      <TextInput value={name} onChangeText={setName} placeholder="账户名称" placeholderTextColor={theme.inkSubtle} style={field} />
      <TextInput value={last4} onChangeText={setLast4} placeholder="4 位尾号，可空" placeholderTextColor={theme.inkSubtle} keyboardType="number-pad" style={field} />
      <TextInput value={opening} onChangeText={setOpening} placeholder="期初余额，例如 88.00" placeholderTextColor={theme.inkSubtle} style={field} />
      <View style={styles.row}>
        {SUPPORTED_CURRENCIES.map((item) => {
          const on = currency === item;
          return (
            <Pressable key={item} accessibilityRole="button" onPress={() => setCurrency(item)} style={[styles.pill, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
              <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.row}>
        {GROUPS.map((item) => {
          const on = groupKind === item.id;
          return (
            <Pressable key={item.id} accessibilityRole="button" onPress={() => setGroupKind(item.id)} style={[styles.pill, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
              <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.switchRow}>
        <Text style={[styles.name, { color: theme.ink }]}>计入净资产</Text>
        <Switch value={net} onValueChange={setNet} trackColor={{ false: color.border, true: theme.primary }} />
      </View>
      <PrimaryButton
        kind={props.controller.currentWorkspace()?.type ?? "personal"}
        label="保存账户"
        onPress={() => {
          const saved = props.controller.createAccountFromPicker({
            name,
            last4,
            currency,
            groupKind,
            openingBalanceText: opening,
            includeInNetWorth: net,
            presetCode,
          });
          if (!saved.ok) {
            setFailure(saved);
            return;
          }
          props.onSaved();
        }}
      />
    </ScrollView>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 8, padding: 12 },
  title: { fontSize: 22, fontWeight: typeRole.emphasis },
  section: { fontWeight: typeRole.emphasis, marginTop: 8 },
  name: { fontWeight: typeRole.emphasis },
  input: { borderRadius: radius.thumb, borderWidth: 1, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { borderRadius: radius.pill, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  bank: { alignItems: "center", borderRadius: radius.card, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
});
