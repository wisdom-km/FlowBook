import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { PersonalHubModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { color, typeRole } from "../tokens/tokens";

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
      <Text style={styles.muted}>{`单位 ${model.currency}`}</Text>
      <GroupedCard>
        <View style={styles.columns}>
          <Metric label="支出" amountMinor={model.expenseMinor} currency={model.currency} hidden={hidden} />
          <Metric label="净支出" amountMinor={model.netExpenseMinor} currency={model.currency} hidden={hidden} />
          <Metric label="收入" amountMinor={model.incomeMinor} currency={model.currency} hidden={hidden} />
        </View>
      </GroupedCard>
      <Text style={styles.section}>订阅雷达</Text>
      <GroupedCard>
        <View style={styles.columns}>
          <Metric label="月均折算" amountMinor={model.monthlyMinor} currency={model.currency} hidden={hidden} />
          <Metric label="全年预计" amountMinor={model.annualMinor} currency={model.currency} hidden={hidden} />
        </View>
        {model.subscriptions.length === 0 ? <Text style={styles.muted}>还没有活跃订阅。</Text> : null}
        {model.subscriptions.map((item, index) => (
          <ListRow key={item.id} last={index === model.subscriptions.length - 1}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.name}>{item.name}</Text>
                <MoneyText amountMinor={item.monthlyMinor} currency={model.currency} hidden={hidden} showCurrency={false} />
              </View>
              {item.trialEnding ? <SemanticBadge tone="danger" label="试用截止" /> : null}
              {item.toCancel ? <SemanticBadge tone="danger" label="To Cancel" /> : null}
            </View>
          </ListRow>
        ))}
      </GroupedCard>
      <GroupedCard>
        <ListRow onPress={props.onOpenCalendar}>
          <Text style={styles.name}>日历导出 ›</Text>
        </ListRow>
        <ListRow last onPress={props.onOpenImport}>
          <Text style={styles.name}>账单导入 ›</Text>
        </ListRow>
      </GroupedCard>
    </ScrollView>
  );
}

function Metric(props: { readonly label: string; readonly amountMinor: number; readonly currency: PersonalHubModel["currency"]; readonly hidden: boolean }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.muted}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} showCurrency={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { padding: 12, gap: 12 },
  title: { fontSize: 22, fontWeight: typeRole.emphasis },
  section: { color: color.ink, fontWeight: typeRole.emphasis },
  columns: { flexDirection: "row" },
  metric: { flex: 1, padding: 12 },
  row: { gap: 6 },
  rowText: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted, paddingHorizontal: 12, paddingBottom: 8 },
});
