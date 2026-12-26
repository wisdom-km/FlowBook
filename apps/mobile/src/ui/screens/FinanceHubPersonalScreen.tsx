import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { selectionFor, shiftPersonalPeriod, type PersonalPeriodMode, type PersonalPeriodSelection } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { SegmentedControl } from "../components/SegmentedControl";
import { SemanticBadge } from "../components/SemanticBadge";
import type { PersonalHubModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { formatNumberOnly } from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, tabularNums, typeRole } from "../tokens/tokens";

interface FinanceHubPersonalScreenProps {
  readonly controller: AppController;
  readonly reloadKey: number;
  readonly onOpenCalendar: () => void;
  readonly onOpenImport: () => void;
}

const MODES: readonly { readonly id: PersonalPeriodMode; readonly label: string }[] = [
  { id: "month", label: "本月" },
  { id: "quarter", label: "本季" },
  { id: "year", label: "本年" },
  { id: "custom_month", label: "自定义" },
];

export function FinanceHubPersonalScreen(props: FinanceHubPersonalScreenProps) {
  const theme = useAppTheme();
  const [model, setModel] = useState<PersonalHubModel | ScreenFailure | null>(null);
  const [selection, setSelection] = useState<PersonalPeriodSelection | null>(null);
  const [picking, setPicking] = useState(false);
  const [draftYear, setDraftYear] = useState(2026);
  const [draftMonth, setDraftMonth] = useState(1);
  useEffect(() => {
    setModel(props.controller.personalHub(selection ?? undefined));
  }, [props.controller, props.reloadKey, selection]);
  if (model === null) {
    return <ScreenNotice title="正在读取个人账务" />;
  }
  if (!model.ok) {
    return <ScreenNotice title="个人账务没有打开" detail={model.message} requestId={model.requestId} />;
  }
  const hidden = props.controller.privacyHidden();
  const current = selection ?? model.selection;
  const topCategories = model.categories.slice(0, 5);
  const choose = (mode: PersonalPeriodMode): void => {
    if (mode === "custom_month") {
      setDraftYear(current.year);
      setDraftMonth(current.month);
      setSelection({ ...current, mode: "custom_month" });
      setPicking(true);
      return;
    }
    setSelection(selectionFor(model.today, mode));
  };
  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScreenTopBar title="账务" />
      <View style={styles.modes}>
        <SegmentedControl options={MODES} value={current.mode} onChange={choose} />
      </View>
      <View style={styles.period}>
        <Pressable accessibilityRole="button" accessibilityLabel="上一期间" onPress={() => setSelection(shiftPersonalPeriod(current, -1))} style={styles.chevron}>
          <Text style={[styles.chevronText, { color: theme.primary }]}>‹</Text>
        </Pressable>
        <Text style={[styles.periodTitle, { color: theme.ink }]}>{model.periodTitle}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="下一期间" onPress={() => setSelection(shiftPersonalPeriod(current, 1))} style={styles.chevron}>
          <Text style={[styles.chevronText, { color: theme.primary }]}>›</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <GroupedCard>
          <View style={styles.head}>
            <Text style={[styles.name, { color: theme.ink }]}>{`${model.periodShortTitle}收支概览`}</Text>
            <Text style={{ color: theme.inkMuted }}>{`单位 ${model.currency}`}</Text>
          </View>
          <View style={styles.columns}>
            <Metric label="支出" amountMinor={model.expenseMinor} currency={model.currency} hidden={hidden} />
            <Metric label="净支出" amountMinor={model.netExpenseMinor} currency={model.currency} hidden={hidden} />
            <Metric label="收入" amountMinor={model.incomeMinor} currency={model.currency} hidden={hidden} tone={theme.primary} />
          </View>
          <View style={[styles.rule, { backgroundColor: theme.border }]} />
          <Text style={[styles.section, { color: theme.ink }]}>支出分类占比</Text>
          {topCategories.length === 0 ? <Text style={[styles.muted, { color: theme.inkMuted }]}>这段时间还没有支出。</Text> : null}
          {topCategories.map((row) => (
            <View key={row.categoryId || "none"} style={styles.share}>
              <View style={styles.shareHead}>
                <Text style={[styles.name, styles.grow, { color: theme.ink }]}>{row.name}</Text>
                <Text style={{ color: theme.inkMuted, fontVariant: tabularNums }}>{hidden ? "**%" : `${row.percent}%`}</Text>
                <Text style={{ color: theme.ink, fontVariant: tabularNums }}>{formatNumberOnly(row.amountMinor, model.currency, hidden)}</Text>
              </View>
              <View style={[styles.track, { backgroundColor: theme.wash }]}>
                <View style={[styles.fill, { backgroundColor: theme.primary, width: hidden ? "0%" : `${row.percent}%` }]} />
              </View>
            </View>
          ))}
        </GroupedCard>
        <GroupedCard>
          <View style={styles.head}>
            <Text style={[styles.name, { color: theme.ink }]}>订阅雷达</Text>
            <Text style={{ color: theme.inkMuted }}>{`单位 ${model.currency}`}</Text>
          </View>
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
      <FlowBottomSheet visible={picking} onClose={() => setPicking(false)}>
        <Text style={[styles.periodTitle, { color: theme.ink }]}>选择年月</Text>
        <View style={styles.picks}>
          {[draftYear - 4, draftYear - 3, draftYear - 2, draftYear - 1, draftYear, draftYear + 1].map((year) => (
            <Pressable key={year} accessibilityRole="button" onPress={() => setDraftYear(year)} style={[styles.pick, { backgroundColor: year === draftYear ? theme.primary : theme.wash }]}>
              <Text style={{ color: year === draftYear ? theme.onPrimary : theme.ink }}>{`${year}年`}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.picks}>
          {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
            <Pressable key={month} accessibilityRole="button" onPress={() => setDraftMonth(month)} style={[styles.pick, { backgroundColor: month === draftMonth ? theme.primary : theme.wash }]}>
              <Text style={{ color: month === draftMonth ? theme.onPrimary : theme.ink }}>{`${month}月`}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setSelection({ mode: "custom_month", year: draftYear, month: draftMonth, quarter: Math.floor((draftMonth - 1) / 3) + 1 });
            setPicking(false);
          }}
          style={[styles.confirm, { backgroundColor: theme.primary }]}
        >
          <Text style={{ color: theme.onPrimary, fontWeight: typeRole.emphasis }}>使用这个月份</Text>
        </Pressable>
      </FlowBottomSheet>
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
  modes: { paddingHorizontal: 12, paddingTop: 8 },
  period: { alignItems: "center", flexDirection: "row", justifyContent: "center", minHeight: 36 },
  chevron: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  chevronText: { fontSize: 22, fontWeight: "700" },
  periodTitle: { fontSize: 16, fontWeight: "700", marginHorizontal: 8 },
  content: { padding: 12, gap: 12 },
  head: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 12 },
  columns: { flexDirection: "row" },
  metric: { alignItems: "center", flex: 1, gap: 4, paddingHorizontal: 6, paddingVertical: 12 },
  rule: { height: 1, marginHorizontal: 14 },
  section: { fontWeight: "700", paddingHorizontal: 14, paddingTop: 10 },
  share: { gap: 4, paddingHorizontal: 14, paddingVertical: 6 },
  shareHead: { alignItems: "center", flexDirection: "row", gap: 8 },
  track: { borderRadius: 3, height: 6, overflow: "hidden" },
  fill: { height: 6 },
  row: { alignItems: "center", flexDirection: "row", gap: 8 },
  name: { fontWeight: typeRole.emphasis },
  grow: { flex: 1 },
  muted: { paddingBottom: 8, paddingHorizontal: 14 },
  shortcut: { alignItems: "center", flexDirection: "row", gap: 8 },
  shortcutCopy: { flex: 1 },
  picks: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  pick: { borderRadius: 12, minHeight: MIN_TOUCH_TARGET, justifyContent: "center", paddingHorizontal: 10 },
  confirm: { alignItems: "center", borderRadius: 14, marginTop: 16, minHeight: MIN_TOUCH_TARGET, justifyContent: "center" },
});
