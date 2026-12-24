import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { PersonalHubModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { color, typeRole, workspaceTheme } from "../tokens/tokens";

interface FinanceHubPersonalScreenProps {
  readonly controller: AppController;
  readonly reloadKey: number;
}

export function FinanceHubPersonalScreen(props: FinanceHubPersonalScreenProps) {
  const theme = workspaceTheme("personal");
  const [model, setModel] = useState<PersonalHubModel | ScreenFailure | null>(null);
  const [note, setNote] = useState<string | null>(null);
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={[styles.title, { color: theme.ink }]}>账务 · 个人</Text>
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
                <MoneyText amountMinor={item.monthlyMinor} currency={model.currency} hidden={hidden} />
              </View>
              {item.trialEnding ? <SemanticBadge tone="danger" label="试用截止" /> : null}
              {item.toCancel ? <SemanticBadge tone="danger" label="To Cancel" /> : null}
            </View>
          </ListRow>
        ))}
      </GroupedCard>
      <GroupedCard>
        <ListRow onPress={() => setNote("日历导出（15）将在 Phase 4B-2 接入。这不是报错。")}>
          <Text style={styles.name}>日历导出（15）</Text>
          <Text style={styles.muted}>Phase 4B-2 接入</Text>
        </ListRow>
        <ListRow last onPress={() => setNote("账单导入（16）将在 Phase 4B-2 接入。这不是报错。")}>
          <Text style={styles.name}>账单导入（16）</Text>
          <Text style={styles.muted}>Phase 4B-2 接入</Text>
        </ListRow>
      </GroupedCard>
      {note !== null ? <Text style={styles.muted}>{note}</Text> : null}
    </ScrollView>
  );
}

function Metric(props: { readonly label: string; readonly amountMinor: number; readonly currency: PersonalHubModel["currency"]; readonly hidden: boolean }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.muted}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: typeRole.emphasis },
  section: { color: color.ink, fontWeight: typeRole.emphasis },
  columns: { flexDirection: "row" },
  metric: { flex: 1, padding: 12 },
  row: { gap: 6 },
  rowText: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted, paddingHorizontal: 12, paddingBottom: 8 },
});
