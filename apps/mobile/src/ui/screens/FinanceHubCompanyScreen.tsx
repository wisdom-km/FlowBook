import { useWindowDimensions } from "react-native";
import { stackAmounts } from "../tokens/moneyFormat";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton } from "../components/FlowButtons";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { CompanyHubModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { calendarPaint } from "../tokens/themes";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, typeRole } from "../tokens/tokens";

interface FinanceHubCompanyScreenProps {
  readonly controller: AppController;
  readonly reloadKey: number;
  readonly onChange: () => void;
  readonly onOpenAdvances: () => void;
}

export function FinanceHubCompanyScreen(props: FinanceHubCompanyScreenProps) {
  const {width, fontScale} = useWindowDimensions();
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
      <ScreenTopBar backgroundColor={theme.card}
        title={(
          <View style={styles.head}>
            <Text style={[styles.title, { color: theme.ink }]}>账务</Text>
            <View style={[styles.gold, { backgroundColor: calendarPaint.companyGoldBg }]}>
              <Text style={{ color: calendarPaint.companyGoldInk, fontWeight: typeRole.emphasis }}>公司</Text>
            </View>
          </View>
        )}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <GroupedCard>
          <View style={styles.cardHead}>
            <Text style={[styles.name, { color: theme.ink }]}>本月收支概览</Text>
            <Text style={{ color: theme.inkMuted }}>{`单位 ${model.currency}`}</Text>
          </View>
          <View style={stackAmounts(width, fontScale, model.currency, [model.incomeMinor, model.expenseMinor, model.profitMinor]) ? styles.stack : styles.columns}>
            <Metric label="营收" amountMinor={model.incomeMinor} currency={model.currency} hidden={hidden} tone={theme.primary} />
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
            <Shortcut title="公私垫付核销" detail="核销个人垫付的公司支出" />
          </ListRow>
          <ListRow last onPress={() => {
            void props.controller.shareAccountantPack().then((packed) => {
              setNote(packed.ok ? packed.message : `${packed.message} ${packed.requestId}`);
            });
          }}>
            <Shortcut title="一键打包给会计" detail="导出本月会计包并分享" />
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

function Metric(props: { readonly label: string; readonly amountMinor: number; readonly currency: CompanyHubModel["currency"]; readonly hidden: boolean; readonly tone?: string }) {
  const theme = useAppTheme();
  return (
    <View style={styles.metric}>
      <Text style={{ color: theme.inkMuted, textAlign: "center" }}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} showCurrency={false} align="center" size="metric" toneColor={props.tone} />
    </View>
  );
}

function Shortcut(props: { readonly title: string; readonly detail: string }) {
  const theme = useAppTheme();
  return (
    <View style={styles.shortcut}>
      <View style={styles.shortcutCopy}>
        <Text style={[styles.name, { color: theme.ink }]}>{props.title}</Text>
        <Text style={{ color: theme.inkMuted }}>{props.detail}</Text>
      </View>
      <ChevronRight color={theme.inkSubtle} size={18} strokeWidth={ICON_STROKE} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, gap: 12 },
  head: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "700" },
  cardHead: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 12 },
  gold: { borderRadius: 999, justifyContent: "center", paddingHorizontal: 8, paddingVertical: 2 },
  columns: { flexDirection: "row" },
  stack: { flexDirection: "column" },
  metric: { flexGrow: 1, flexBasis: "auto", alignItems: "center", paddingVertical: 12, paddingHorizontal: 6, gap: 4 },
  shortcut: { alignItems: "center", flexDirection: "row", gap: 8 },
  shortcutCopy: { flex: 1 },
  strip: { flexDirection: "row", gap: 8 },
  row: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  name: { fontWeight: typeRole.emphasis },
  muted: {},
});
