import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { PersonalHubModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, typeRole } from "../tokens/tokens";

interface FinanceHubPersonalScreenProps {
  readonly controller: AppController;
  readonly reloadKey: number;
  readonly onOpenCalendar: () => void;
  readonly onOpenImport: () => void;
}

export function FinanceHubPersonalScreen(props: FinanceHubPersonalScreenProps) {
  const theme = useAppTheme();
  const [model, setModel] = useState<PersonalHubModel | ScreenFailure | null>(null);
  useEffect(() => {
    setModel(props.controller.personalHub());
  }, [props.controller, props.reloadKey]);
  if (model === null) {
    return <ScreenNotice title="正在读取个人账务" />;
  }
  if (!model.ok) {
    return <ScreenNotice title="个人账务没有打开" detail={model.message} requestId={model.requestId} />;
  }
  const hidden = props.controller.privacyHidden();
  return (
    <ScrollView style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}>
      <Text style={[styles.title, { color: theme.ink }]}>账务 · 个人</Text>
      <GroupedCard>
        <CardHead title="本月收支概览" currency={model.currency} />
        <View style={styles.columns}>
          <Metric label="支出" amountMinor={model.expenseMinor} currency={model.currency} hidden={hidden} />
          <Metric label="净支出" amountMinor={model.netExpenseMinor} currency={model.currency} hidden={hidden} />
          <Metric label="收入" amountMinor={model.incomeMinor} currency={model.currency} hidden={hidden} tone={theme.primary} />
        </View>
      </GroupedCard>
      <GroupedCard>
        <CardHead title="订阅雷达" currency={model.currency} />
        <View style={styles.columns}>
          <Metric label="月均折算" amountMinor={model.monthlyMinor} currency={model.currency} hidden={hidden} />
          <Metric label="全年预计" amountMinor={model.annualMinor} currency={model.currency} hidden={hidden} />
        </View>
        {model.subscriptions.length === 0 ? <Text style={[styles.muted, { color: theme.inkMuted }]}>还没有活跃订阅。</Text> : null}
        {model.subscriptions.map((item, index) => (
          <ListRow key={item.id} last={index === model.subscriptions.length - 1}>
            <View style={styles.row}>
              <Text style={[styles.name, styles.grow, { color: theme.ink }]}>{item.name}</Text>
              <MoneyText amountMinor={item.monthlyMinor} currency={model.currency} hidden={hidden} showCurrency={false} align="right" />
              {item.trialEnding ? <SemanticBadge tone="danger" label="试用截止" /> : null}
              {item.toCancel ? <SemanticBadge tone="danger" label="To Cancel" /> : null}
            </View>
          </ListRow>
        ))}
      </GroupedCard>
      <GroupedCard>
        <Shortcut title="日历导出" detail="把本月日历交给系统分享" onPress={props.onOpenCalendar} />
        <Shortcut title="账单导入" detail="导入微信或支付宝账单" last onPress={props.onOpenImport} />
      </GroupedCard>
    </ScrollView>
  );
}

function CardHead(props: { readonly title: string; readonly currency: string }) {
  const theme = useAppTheme();
  return (
    <View style={styles.head}>
      <Text style={[styles.name, { color: theme.ink }]}>{props.title}</Text>
      <Text style={{ color: theme.inkMuted }}>{`单位 ${props.currency}`}</Text>
    </View>
  );
}

function Metric(props: { readonly label: string; readonly amountMinor: number; readonly currency: PersonalHubModel["currency"]; readonly hidden: boolean; readonly tone?: string }) {
  const theme = useAppTheme();
  return (
    <View style={styles.metric}>
      <Text style={{ color: theme.inkMuted, textAlign: "center" }}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} showCurrency={false} align="center" size="metric" toneColor={props.tone} />
    </View>
  );
}

function Shortcut(props: { readonly title: string; readonly detail: string; readonly onPress: () => void; readonly last?: boolean }) {
  const theme = useAppTheme();
  return (
    <ListRow last={props.last} onPress={props.onPress}>
      <View style={styles.shortcut}>
        <View style={styles.shortcutCopy}>
          <Text style={[styles.name, { color: theme.ink }]}>{props.title}</Text>
          <Text style={{ color: theme.inkMuted }}>{props.detail}</Text>
        </View>
        <ChevronRight color={theme.inkSubtle} size={18} strokeWidth={ICON_STROKE} />
      </View>
    </ListRow>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, gap: 12 },
  title: { fontSize: 22, fontWeight: typeRole.emphasis, textAlign: "center" },
  head: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 12 },
  columns: { flexDirection: "row" },
  metric: { flex: 1, alignItems: "center", paddingVertical: 12, paddingHorizontal: 6, gap: 4 },
  row: { alignItems: "center", flexDirection: "row", gap: 8 },
  name: { fontWeight: typeRole.emphasis },
  grow: { flex: 1 },
  muted: { paddingHorizontal: 14, paddingBottom: 8 },
  shortcut: { alignItems: "center", flexDirection: "row", gap: 8 },
  shortcutCopy: { flex: 1 },
});
