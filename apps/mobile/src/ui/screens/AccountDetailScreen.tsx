import { ScreenTopBar } from "../components/ScreenTopBar";
import { useEffect, useState } from "react";
import { Archive } from "lucide-react-native";
import { ActionSheet } from "../components/ActionSheet";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { FlowSwitch } from "../components/FlowSwitch";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { PrimaryButton } from "../components/FlowButtons";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import type { AccountDetailModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

const ACTION_LABEL = { reconcile: "校准真实余额", valuation: "更新最新估值", opening: "修正期初余额" } as const;

interface AccountDetailScreenProps {
  readonly controller: AppController;
  readonly accountId: string;
  readonly reloadKey: number;
  readonly onClose: () => void;
  readonly onOpenEntry: (entryId: string) => void;
  readonly onChange: () => void;
}

export function AccountDetailScreen(props: AccountDetailScreenProps) {
  const theme = useAppTheme();
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const [model, setModel] = useState<AccountDetailModel | ScreenFailure | null>(null);
  const [amountText, setAmountText] = useState("");
  const [open, setOpen] = useState(false);
  const [remove,setRemove]=useState(false);
  const [success,setSuccess]=useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  function reload(): void {
    setModel(props.controller.accountDetail(props.accountId));
  }
  useEffect(() => {
    reload();
  }, [props.controller, props.accountId, props.reloadKey]);
  if (model === null) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <ScreenNotice title="正在读取账户" />
      </View>
    );
  }
  if (!model.ok) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <ScreenNotice title="账户没有打开" detail={model.message} requestId={model.requestId} />
      </View>
    );
  }
  const hidden = props.controller.privacyHidden();
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      {theme.chrome && <ScreenTopBar title="账户详情" />}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          <BankBadge bankPresetCode={model.bankPresetCode} />
          <View style={styles.rowText}>
            <Text style={[styles.title, { color: theme.ink }]}>{model.name}</Text>
            <Text style={{ color: theme.inkMuted, marginTop: 3 }}>{model.tail}</Text>
          </View>
        {kind==="personal" && !hidden && <Pressable accessibilityRole="button" accessibilityLabel="移除账户" onPress={()=>setRemove(true)}
          style={[styles.remove,{backgroundColor:theme.card}]}>
          <Archive size={17} color={color.danger}/><Text style={[styles.warn,{fontWeight:"700"}]}>移除账户</Text></Pressable>}
        </View>
        {model.credit && <>
          <Text style={{ color: theme.ink }}>账单日 {model.credit.billing ?? "未设置"} · 还款日 {model.credit.due ?? "未设置"}</Text>
          {model.credit.limit !== null && <>
            <Text style={{ color: theme.inkMuted }}>信用额度</Text>
            <MoneyText amountMinor={model.credit.limit} currency={model.currency} hidden={hidden} size="section" />
          </>}
          <Text style={{ color: theme.inkMuted }}>账面欠款 · 本期应还以实际账单为准。还款请使用转账，从付款账户转入此账户。</Text>
        </>}
        <MoneyText amountMinor={model.balanceMinor} currency={model.currency} hidden={hidden} size="section" />
        <View style={styles.switchRow}>
          <Text style={[styles.name, { color: theme.ink }]}>计入净资产</Text>
          <FlowSwitch
            value={model.includeInNetWorth}
            onValueChange={(include) => {
              const saved = props.controller.setAccountInNetWorth(model.accountId, include);
              setSuccess(saved.posted); setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
              if (saved.posted) {
                reload();
                props.onChange();
              }
            }}
          />
        </View>
        <PrimaryButton kind={kind} label={ACTION_LABEL[model.action]} onPress={() => setOpen(true)} />
        {remove && !hidden && <ActionSheet title="移除账户？" detail={model.name+"\n归档后不再用于新交易，历史流水保留。仅限余额为零且没有活跃订阅的账户。"}
          close={()=>setRemove(false)} confirm="确认移除" apply={()=>{
            setRemove(false);
            const message=props.controller.archivePersonalAccount(model.accountId);
            if(message){ setSuccess(false); setNotice(message); }
            else {props.onChange();props.onClose();}
          }}/>}
        {notice !== null ? <Text selectable style={{color:success?color.success:color.danger}}>{notice}</Text> : null}
        <Text style={[styles.section, { color: theme.ink }]}>绑定在此卡的活跃订阅</Text>
        <GroupedCard>
          <ListRow>
            <View style={styles.between}>
              <Text style={[styles.name, { color: theme.ink }]}>{model.subscriptionEstimate ? "月均折算合计（估算）" : "月均折算合计"}</Text>
              <MoneyText amountMinor={model.subscriptionMonthlyMinor} currency={model.baseCurrency} hidden={hidden} />
            </View>
          </ListRow>
          {model.subscriptionEstimate && <Text style={[styles.muted, { color: theme.inkMuted }]}>外币按内置参考汇率折算。</Text>}
          {model.subscriptions.length === 0 ? <Text style={[styles.muted, { color: theme.inkMuted }]}>这张卡没有活跃订阅。</Text> : null}
          {model.subscriptions.map((item, index) => (
            <ListRow key={item.id} last={index === model.subscriptions.length - 1}>
              <View style={styles.between}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: theme.ink }]}>{item.name}</Text>
                  {item.originalCharge ? <Text style={{ color: theme.inkMuted }}>
                    每期原价 {formatDisplayMoney(item.originalCharge.amountMinor, item.originalCharge.currency, hidden)}
                  </Text> : null}
                </View>
                <View>
                  <MoneyText amountMinor={item.monthlyMinor} currency={model.baseCurrency} hidden={hidden} />
                  {item.originalCharge ? <Text style={{ color: theme.inkMuted }}>月均折算估算</Text> : null}
                </View>
              </View>
            </ListRow>
          ))}
        </GroupedCard>
        <Text style={[styles.section, { color: theme.ink }]}>近期流水</Text>
        {model.recent.length === 0 ? <ScreenNotice title="这个账户还没有流水" /> : null}
        <GroupedCard>
          {model.recent.map((item, index) => (
            <ListRow key={item.entryId} last={index === model.recent.length - 1} onPress={() => props.onOpenEntry(item.entryId)}>
              <View style={styles.between}>
                <View>
                  <Text style={[styles.name, { color: theme.ink }]}>{item.description}</Text>
                  <Text style={{ color: theme.inkMuted, marginTop: 3 }}>{item.date}</Text>
                </View>
                <MoneyText amountMinor={item.amountMinor} currency={item.currency} hidden={hidden} />
              </View>
            </ListRow>
          ))}
        </GroupedCard>
      </ScrollView>
      <FlowBottomSheet visible={open} onClose={() => setOpen(false)}>
        <Text style={[styles.title, { color: theme.ink }]}>{ACTION_LABEL[model.action]}</Text>
        <Text style={[styles.muted, { color: theme.inkMuted }]}>输入真实余额。校准差额不计入本月消费。</Text>
        <TextInput
          value={amountText}
          onChangeText={setAmountText}
          keyboardType="decimal-pad"
          placeholder="真实余额"
          placeholderTextColor={theme.inkSubtle}
          style={[styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }]}
        />
        <PrimaryButton
          kind={kind}
          label="确认"
          onPress={() => {
            const saved = props.controller.calibrateAccount({ accountId: model.accountId, amountText });
            setSuccess(saved.posted); setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
            if (saved.posted) {
              setOpen(false);
              setAmountText("");
              reload();
              props.onChange();
            }
          }}
        />
      </FlowBottomSheet>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, gap: 10 },
  head: { alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flex: 1 },
  title: { fontSize: 20, fontWeight: typeRole.emphasis },
  section: { fontWeight: typeRole.emphasis, marginTop: 8 },
  name: { fontWeight: typeRole.emphasis },
  muted: { padding: 12 },
  remove:{alignSelf:"center",minHeight:44,paddingHorizontal:12,borderRadius:14,borderWidth:1,borderColor:color.danger,flexDirection:"row",alignItems:"center",gap:7},
  warn: { color: color.danger },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
  between: { flexWrap: "wrap", gap: 6, alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  input: { borderRadius: radius.thumb, borderWidth: 1, marginVertical: 8, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
});
