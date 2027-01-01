import { ScreenTopBar } from "../components/ScreenTopBar";
import { personalAccountSeed } from "../model/personalAccountSeed";
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { ChevronRight, Search } from "lucide-react-native";
import { SUPPORTED_CURRENCIES, type CurrencyCode, type GroupKind } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { FlowSwitch } from "../components/FlowSwitch";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { SegmentedControl } from "../components/SegmentedControl";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";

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
  { id: "receivable", label: "借出" },
  { id: "liability", label: "负债" },
];

interface BankAccountPickerScreenProps {
  readonly controller: AppController;
  readonly initialMode?: "bank" | "valuation";
  readonly editing?: boolean;
  readonly onEditing?: (value: boolean) => void;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

export function BankAccountPickerScreen(props: BankAccountPickerScreenProps) {
  const theme = useAppTheme();
  const initialMode = props.initialMode ?? "bank";
  const [mode, setMode] = useState<"bank" | "valuation">(initialMode);
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<(typeof REGIONS)[number]["id"]>("all");
  const [name, setName] = useState("");
  const [last4, setLast4] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("CNY");
  const [groupKind, setGroupKind] = useState<GroupKind>(initialMode === "valuation" ? "valuation" : "liquid");
  const [opening, setOpening] = useState("");
  const [net, setNet] = useState(true);
  const [presetCode, setPresetCode] = useState<string | null>(null);
  const [billing, setBilling] = useState("");
  const [due, setDue] = useState("");
  const [limit, setLimit] = useState("");
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const banks = mode === "bank" ? props.controller.searchBanks(query, region) : props.controller.searchValuationAssets(query);
  const valuation = mode === "valuation";
  const workspace = props.controller.currentWorkspace();
  const personal = workspace?.type === "personal";
  const submitted = useRef(false);
  function openDetails(item?: (typeof banks)[number]) {
    const seed = personalAccountSeed(mode, workspace?.baseCurrency ?? "CNY", item);
    setBilling(""); setDue(""); setLimit("");
    setName(seed.name);
    setLast4(seed.last4);
    setCurrency(seed.currency);
    setGroupKind(seed.groupKind);
    setOpening(seed.opening);
    setNet(seed.net);
    setPresetCode(seed.presetCode);
    setFailure(null);
    submitted.current = false;
    props.onEditing?.(true);
  }
  const form = (
        <GroupedCard>
          <View style={styles.fields}>
            <Text style={{ color: theme.inkMuted }}>{valuation ? "资产名称" : "账户名称"}</Text>
            <TextInput value={name} onChangeText={setName} placeholder={valuation ? "例如 实物黄金" : "例如 工资卡"} placeholderTextColor={theme.inkSubtle} style={[styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }]} />
            {valuation ? null : (
              <>
                <Text style={{ color: theme.inkMuted }}>4 位尾号（选填）</Text>
                <TextInput value={last4} onChangeText={setLast4} placeholder="8842" placeholderTextColor={theme.inkSubtle} keyboardType="number-pad" style={[styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }]} />
              </>
            )}
            <Text style={{ color: theme.inkMuted }}>{valuation ? "当前估值（例如 50000.00）" : groupKind === "liability" ? "期初欠款（填正数，不是额度）" : "期初余额"}</Text>
            <TextInput value={opening} onChangeText={setOpening} placeholder="例如 88.00" placeholderTextColor={theme.inkSubtle} style={[styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }]} />
            {personal && groupKind === "liability" && <>
              <Text style={{ color: theme.inkMuted }}>信用额度（选填）</Text>
              <TextInput value={limit} onChangeText={setLimit} keyboardType="decimal-pad" accessibilityLabel="信用额度" style={[styles.input, { color: theme.ink, borderColor: theme.border }]} />
              <Text style={{ color: theme.inkMuted }}>每月账单日（1–31，选填）</Text>
              <TextInput value={billing} onChangeText={setBilling} keyboardType="number-pad" accessibilityLabel="账单日" style={[styles.input, { color: theme.ink, borderColor: theme.border }]} />
              <Text style={{ color: theme.inkMuted }}>每月还款日（1–31，选填）</Text>
              <TextInput value={due} onChangeText={setDue} keyboardType="number-pad" accessibilityLabel="还款日" style={[styles.input, { color: theme.ink, borderColor: theme.border }]} />
              <Text style={{ color: theme.inkMuted }}>还款日显示在流水日历，短月取最后一天。仅作提示，不自动扣款。</Text>
            </>}
            <Text style={{ color: theme.inkMuted }}>账户币种</Text>
            <View style={styles.row}>
              {SUPPORTED_CURRENCIES.map((item) => {
                const on = currency === item;
                return (
                  <Pressable key={item} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8 }} onPress={() => setCurrency(item)} style={[styles.pill, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                    <Text style={{ color: on ? theme.onPrimary : theme.ink, fontSize: 13, fontWeight: typeRole.emphasis }}>{item}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={{ color: theme.inkMuted }}>资产分层</Text>
            <View style={styles.row}>
              {GROUPS.map((item) => {
                const on = groupKind === item.id;
                return (
                  <Pressable key={item.id} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8 }} onPress={() => setGroupKind(item.id)} style={[styles.pill, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                    <Text style={{ color: on ? theme.onPrimary : theme.ink, fontSize: 13, fontWeight: typeRole.emphasis }}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.switchRow}>
              <Text style={[styles.name, { color: theme.ink }]}>计入净资产</Text>
              <FlowSwitch value={net} onValueChange={setNet} />
            </View>
            <PrimaryButton
              kind={props.controller.currentWorkspace()?.type ?? "personal"}
              label="保存账户"
              onPress={() => {
                if (submitted.current) return;
                const saved = props.controller.createAccountFromPicker({
                  name,
                  last4,
                  currency,
                  groupKind,
                  openingBalanceText: opening, billingDayText: billing, dueDayText: due, creditLimitText: limit,
                  includeInNetWorth: net,
                  presetCode,
                });
                if (!saved.ok) {
                  setFailure(saved);
                  return;
                }
                submitted.current = true;
                props.onSaved();
              }}
            />
          </View>
        </GroupedCard>
  );
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      {personal && !props.editing && <ScreenTopBar title={valuation ? "添加投资 / 固定资产" : "添加账户"} />}
      <View style={styles.screen} pointerEvents={props.editing ? "none" : "auto"} importantForAccessibility={props.editing ? "no-hide-descendants" : "auto"}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {personal ? null : <Text style={[styles.title, { color: theme.ink }]}>{valuation ? "添加投资 / 固定资产" : "添加账户"}</Text>}
        <SegmentedControl
          options={[{ id: "bank", label: "银行与钱包" }, { id: "valuation", label: "投资与固定资产" }]}
          value={mode}
          onChange={(value) => {
            setMode(value);
            setPresetCode(null);
            setGroupKind(value === "valuation" ? "valuation" : "liquid");
            if (value === "valuation") {
              setLast4("");
            }
          }}
        />
        {!personal && failure !== null ? <ScreenNotice title="账户没有保存" detail={failure.message} requestId={failure.requestId} /> : null}
        <View style={[styles.search, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Search color={theme.inkSubtle} size={16} strokeWidth={ICON_STROKE} />
          <TextInput value={query} onChangeText={setQuery} placeholder={valuation ? "搜索黄金、基金定投、股票、期权或定期" : "搜索信用卡、银行、花呗或钱包"} placeholderTextColor={theme.inkSubtle} style={[styles.searchInput, { color: theme.ink }]} />
        </View>
        {valuation ? null : (
          <View style={styles.row}>
            {REGIONS.map((item) => {
              const on = region === item.id;
              return (
                <Pressable key={item.id} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8 }} onPress={() => setRegion(item.id)} style={[styles.pill, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                  <Text style={{ color: on ? theme.onPrimary : theme.ink, fontSize: 13, fontWeight: typeRole.emphasis }}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        {banks.length === 0 ? <ScreenNotice title={valuation ? "没有匹配的估值资产" : "没有匹配的银行"} detail="可以在下面自定义名称。" /> : (
          <GroupedCard>
            {banks.map((item, index) => {
              const on = presetCode === item.code;
              return (
                <ListRow key={item.code} last={index === banks.length - 1} onPress={() => { if (personal) { openDetails(item); return; } setPresetCode(item.code); setName(item.name); setCurrency(item.currency); setGroupKind(valuation ? "valuation" : item.groupKind); }}>
                  <View style={[styles.bank, { backgroundColor: on ? theme.primary : "transparent" }]}>
                    <BankBadge bankPresetCode={item.code} />
                    <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item.name}</Text>
                    <Text style={[styles.currency, { backgroundColor: on ? theme.card : theme.surfaceSubtle, color: on ? theme.ink : theme.inkMuted }]}>{item.currency}</Text>
                    {personal && <ChevronRight size={18} color={theme.inkMuted} />}
                  </View>
                </ListRow>
              );
            })}
          </GroupedCard>
        )}
        {!personal && <Text style={[styles.section, { color: theme.ink }]}>{valuation ? "自定义估值资产" : "自定义账户"}</Text>}
        {personal ? <GroupedCard>
          <ListRow last onPress={() => openDetails()}>
            <View style={styles.bank}>
              <Text style={[styles.name, { color: theme.ink }]}>{valuation ? "自定义估值资产" : "自定义账户"}</Text>
              <ChevronRight size={18} color={theme.inkMuted} />
            </View>
          </ListRow>
        </GroupedCard> : form}
      </ScrollView>
      </View>
      {personal && props.editing && <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.canvas }]}>
        <ScreenTopBar title={valuation ? "新建估值资产" : "新建账户"} />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {failure && <ScreenNotice title="账户没有保存" detail={failure.message} requestId={failure.requestId} />}
          {form}
          <SecondaryButton kind="personal" label="取消" onPress={() => props.onEditing?.(false)} />
        </ScrollView>
      </View>}
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 8, padding: 12 },
  title: { fontSize: 20, fontWeight: typeRole.emphasis, textAlign: "center" },
  section: { fontWeight: typeRole.emphasis, marginTop: 8 },
  name: { flex: 1, fontWeight: typeRole.emphasis },
  search: { alignItems: "center", borderRadius: radius.pill, borderWidth: 1, flexDirection: "row", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  searchInput: { flex: 1, minHeight: MIN_TOUCH_TARGET, paddingLeft: 8 },
  input: { borderRadius: radius.thumb, borderWidth: 1, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  fields: { gap: 6, padding: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  bank: { alignItems: "center", borderRadius: radius.thumb, flexDirection: "row", gap: 10, marginHorizontal: -6, paddingHorizontal: 6, paddingVertical: 2 },
  currency: { borderRadius: radius.pill, fontSize: 12, overflow: "hidden", paddingHorizontal: 8, paddingVertical: 2 },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
});
