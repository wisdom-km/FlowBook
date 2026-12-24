import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton } from "../components/FlowButtons";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { CompanyHubModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { calendarPaint } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, typeRole } from "../tokens/tokens";

interface FinanceHubCompanyScreenProps {
  readonly controller: AppController;
  readonly reloadKey: number;
  readonly onChange: () => void;
  readonly onOpenAdvances: () => void;
}

export function FinanceHubCompanyScreen(props: FinanceHubCompanyScreenProps) {
  const theme = useAppTheme();
  const [model, setModel] = useState<CompanyHubModel | ScreenFailure | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmLock, setConfirmLock] = useState(false);
  function reload(): void {
    setModel(props.controller.companyHub());
  }
  useEffect(() => {
    reload();
  }, [props.controller, props.reloadKey]);
  if (model === null) {
    return <ScreenNotice title="正在读取公司账务" />;
  }
  if (!model.ok) {
    return <ScreenNotice title="公司账务没有打开" detail={model.message} requestId={model.requestId} />;
  }
  const hidden = props.controller.privacyHidden();
  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <Text style={[styles.title, { color: theme.ink }]}>账务 · 公司</Text>
          <View style={[styles.gold, { backgroundColor: calendarPaint.companyGoldBg }]}>
            <Text style={{ color: calendarPaint.companyGoldInk, fontWeight: typeRole.emphasis }}>公司</Text>
          </View>
        </View>
        <GroupedCard>
          <Text style={[styles.unit, { color: theme.inkMuted }]}>{`单位 ${model.currency}`}</Text>
          <View style={styles.columns}>
            <Metric label="营收" amountMinor={model.incomeMinor} currency={model.currency} hidden={hidden} />
            <Metric label="费用" amountMinor={model.expenseMinor} currency={model.currency} hidden={hidden} />
            <Metric label="净利" amountMinor={model.profitMinor} currency={model.currency} hidden={hidden} />
          </View>
        </GroupedCard>
        <Pressable accessibilityRole="button" style={styles.strip}>
          <SemanticBadge tone="warning" label={`缺票待补 ${model.missingReceipts}`} />
          <SemanticBadge tone="info" label={`待审报销 ${model.pendingApprovals}`} />
        </Pressable>
        <Text style={[styles.muted, { color: theme.inkMuted }]}>{model.periodLocked ? `${model.period} 已封账` : `${model.period} 尚未封账`}</Text>
        <PrimaryButton kind="company" label="月度封账" disabled={model.periodLocked} onPress={() => setConfirmLock(true)} />
        {model.openItems.length === 0 ? <Text style={[styles.muted, { color: theme.inkMuted }]}>没有未结的应收或应付。</Text> : null}
        <GroupedCard>
          {model.openItems.map((item, index) => (
            <ListRow key={item.id} last={index === model.openItems.length - 1}>
              <View style={styles.row}>
                <Text style={[styles.name, { color: theme.ink }]}>{`${item.kind === "receivable" ? "应收" : "应付"} · ${item.title}`}</Text>
                <MoneyText amountMinor={item.amountMinor} currency={model.currency} hidden={hidden} showCurrency={false} />
              </View>
            </ListRow>
          ))}
          <ListRow onPress={props.onOpenAdvances}>
            <Text style={[styles.name, { color: theme.ink }]}>公私垫付核销 ›</Text>
          </ListRow>
          <ListRow last onPress={() => {
            void props.controller.shareAccountantPack().then((packed) => {
              setNote(packed.ok ? packed.message : `${packed.message} ${packed.requestId}`);
            });
          }}>
            <Text style={[styles.name, { color: theme.ink }]}>一键打包给会计 ›</Text>
          </ListRow>
        </GroupedCard>
        {note !== null ? <Text style={[styles.muted, { color: theme.inkMuted }]}>{note}</Text> : null}
      </ScrollView>
      <FlowBottomSheet visible={confirmLock} onClose={() => setConfirmLock(false)}>
        <Text style={[styles.title, { color: theme.ink }]}>确认封账</Text>
        <Text style={[styles.muted, { color: theme.inkMuted }]}>封账后本月分录不能再改，也不会删除原账。</Text>
        <PrimaryButton
          kind="company"
          label="确认封账"
          onPress={() => {
            const saved = props.controller.lockCurrentPeriod();
            setConfirmLock(false);
            setNote(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
            if (saved.posted) {
              reload();
              props.onChange();
            }
          }}
        />
      </FlowBottomSheet>
    </View>
  );
}

function Metric(props: { readonly label: string; readonly amountMinor: number; readonly currency: CompanyHubModel["currency"]; readonly hidden: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={styles.metric}>
      <Text style={[styles.muted, { color: theme.inkMuted }]}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} showCurrency={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, gap: 12 },
  head: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  title: { fontSize: 22, fontWeight: typeRole.emphasis },
  unit: { paddingHorizontal: 12, paddingTop: 8, textAlign: "center" },
  gold: { borderRadius: 999, minHeight: MIN_TOUCH_TARGET, justifyContent: "center", paddingHorizontal: 12 },
  columns: { flexDirection: "row" },
  metric: { flex: 1, padding: 12 },
  strip: { flexDirection: "row", gap: 8 },
  row: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  name: { fontWeight: typeRole.emphasis },
  muted: {},
});
