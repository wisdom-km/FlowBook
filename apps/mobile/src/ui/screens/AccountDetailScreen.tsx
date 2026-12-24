import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton } from "../components/FlowButtons";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import type { AccountDetailModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme } from "../tokens/tokens";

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
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const theme = workspaceTheme(kind);
  const [model, setModel] = useState<AccountDetailModel | ScreenFailure | null>(null);
  const [amountText, setAmountText] = useState("");
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  function reload(): void {
    setModel(props.controller.accountDetail(props.accountId));
  }
  useEffect(() => {
    reload();
  }, [props.controller, props.accountId, props.reloadKey]);
  if (model === null) {
    return <ScreenNotice title="正在读取账户" />;
  }
  if (!model.ok) {
    return <ScreenNotice title="账户没有打开" detail={model.message} requestId={model.requestId} />;
  }
  const hidden = props.controller.privacyHidden();
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={props.onClose} style={styles.hit}>
          <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>返回</Text>
        </Pressable>
        <View style={styles.head}>
          <BankBadge bankPresetCode={model.bankPresetCode} />
          <View style={styles.rowText}>
            <Text style={styles.title}>{model.name}</Text>
            <Text style={styles.muted}>{model.tail}</Text>
          </View>
        </View>
        <MoneyText amountMinor={model.balanceMinor} currency={model.currency} hidden={hidden} size="section" />
        <View style={styles.switchRow}>
          <Text style={styles.name}>计入净资产</Text>
          <Switch
            value={model.includeInNetWorth}
            onValueChange={(include) => {
              const saved = props.controller.setAccountInNetWorth(model.accountId, include);
              setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
              if (saved.posted) {
                reload();
                props.onChange();
              }
            }}
            trackColor={{ true: theme.primary, false: color.border }}
          />
        </View>
        <PrimaryButton kind={kind} label={ACTION_LABEL[model.action]} onPress={() => setOpen(true)} />
        {notice !== null ? <Text selectable style={styles.warn}>{notice}</Text> : null}
        <Text style={styles.section}>绑定在此卡的活跃订阅</Text>
        <GroupedCard>
          <ListRow>
            <View style={styles.between}>
              <Text style={styles.name}>月均折算合计</Text>
              <MoneyText amountMinor={model.subscriptionMonthlyMinor} currency={model.baseCurrency} hidden={hidden} />
            </View>
          </ListRow>
          {model.subscriptions.length === 0 ? <Text style={styles.muted}>这张卡没有活跃订阅。</Text> : null}
          {model.subscriptions.map((item, index) => (
            <ListRow key={item.id} last={index === model.subscriptions.length - 1}>
              <View style={styles.between}>
                <Text style={styles.name}>{item.name}</Text>
                <MoneyText amountMinor={item.monthlyMinor} currency={model.baseCurrency} hidden={hidden} />
              </View>
            </ListRow>
          ))}
        </GroupedCard>
        <Text style={styles.section}>近期流水</Text>
        {model.recent.length === 0 ? <ScreenNotice title="这个账户还没有流水" /> : null}
        <GroupedCard>
          {model.recent.map((item, index) => (
            <ListRow key={item.entryId} last={index === model.recent.length - 1} onPress={() => props.onOpenEntry(item.entryId)}>
              <View style={styles.between}>
                <View>
                  <Text style={styles.name}>{item.description}</Text>
                  <Text style={styles.muted}>{item.date}</Text>
                </View>
                <MoneyText amountMinor={item.amountMinor} currency={item.currency} hidden={hidden} />
              </View>
            </ListRow>
          ))}
        </GroupedCard>
      </ScrollView>
      <FlowBottomSheet visible={open} onClose={() => setOpen(false)}>
        <Text style={styles.title}>{ACTION_LABEL[model.action]}</Text>
        <Text style={styles.muted}>输入真实余额。校准差额不计入本月消费。</Text>
        <TextInput value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="真实余额" placeholderTextColor={color.inkSubtle} style={styles.input} />
        <PrimaryButton
          kind={kind}
          label="确认"
          onPress={() => {
            const saved = props.controller.calibrateAccount({ accountId: model.accountId, amountText });
            setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
            if (saved.posted) {
              setOpen(false);
              setAmountText("");
              reload();
              props.onChange();
            }
          }}
        />
      </FlowBottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { padding: 16, gap: 10 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  head: { alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flex: 1 },
  title: { color: color.ink, fontSize: 20, fontWeight: typeRole.emphasis },
  section: { color: color.ink, fontWeight: typeRole.emphasis, marginTop: 8 },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted, padding: 12 },
  warn: { color: color.danger },
  switchRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
  between: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  input: { borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, color: color.ink, marginVertical: 8, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 10 },
});
