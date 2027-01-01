import { useWindowDimensions } from "react-native";
import { stackAmounts } from "../tokens/moneyFormat";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react-native";
import { periodDateRange, selectionFor, shiftPersonalPeriod, tryNormalizeCustomRange, type PersonalPeriodSelection } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { CustomRangeSheet } from "../components/CustomRangeSheet";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { SegmentedControl } from "../components/SegmentedControl";
import { SemanticBadge } from "../components/SemanticBadge";
import type { PersonalHubModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { formatDisplayMoney, formatNumberOnly } from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, tabularNums, typeRole } from "../tokens/tokens";

interface FinanceHubPersonalScreenProps {
  readonly controller: AppController;
  readonly reloadKey: number;
  readonly onOpenCalendar: () => void;
  readonly onOpenImport: () => void;
}

const MODES = [
  { id: "month", label: "本月" },
  { id: "quarter", label: "本季" },
  { id: "year", label: "本年" },
  { id: "custom_range", label: "自定义" },
] as const;

type HubMode = (typeof MODES)[number]["id"];

export function FinanceHubPersonalScreen(props: FinanceHubPersonalScreenProps) {
  const {width, fontScale} = useWindowDimensions();
  const theme = useAppTheme();
  const [model, setModel] = useState<PersonalHubModel | ScreenFailure | null>(null);
  const [selection, setSelection] = useState<PersonalPeriodSelection | null>(null);
  const [picking, setPicking] = useState(false);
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
  const shownMode: HubMode = current.mode === "quarter" || current.mode === "year" || current.mode === "custom_range" ? current.mode : "month";
  const ranged = periodDateRange(current);
  const choose = (mode: HubMode): void => {
    if (mode === "custom_range") {
      setPicking(true);
      return;
    }
    setSelection(selectionFor(model.today, mode));
  };
  const periodLabel = <Text numberOfLines={1} style={[styles.periodTitle, { color: theme.ink }]}>{model.periodTitle}</Text>;
  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScreenTopBar backgroundColor={theme.card} title="账务" />
      <View style={styles.modes}>
        <SegmentedControl options={MODES} value={shownMode} onChange={choose} />
      </View>
      <View style={styles.period}>
        {current.mode === "custom_range" ? <View style={styles.arrowSlot} /> : (
          <Pressable accessibilityRole="button" accessibilityLabel="上一期间" onPress={() => setSelection(shiftPersonalPeriod(current, -1))} style={styles.arrowSlot}>
            <ChevronLeft size={18} color={theme.primary} strokeWidth={ICON_STROKE} />
          </Pressable>
        )}
        <View style={styles.periodMid}>
          {current.mode === "quarter" ? (
            <View style={[styles.periodCapsule, { backgroundColor: theme.wash }]}>
              {periodLabel}
            </View>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="修改区间" hitSlop={{ top: 4, bottom: 4 }} onPress={() => setPicking(true)} style={[styles.periodCapsule, { backgroundColor: theme.wash }]}>
              {periodLabel}
              <ChevronDown size={15} color={theme.inkMuted} strokeWidth={ICON_STROKE} />
            </Pressable>
          )}
        </View>
        {current.mode === "custom_range" ? <View style={styles.arrowSlot} /> : (
          <Pressable accessibilityRole="button" accessibilityLabel="下一期间" onPress={() => setSelection(shiftPersonalPeriod(current, 1))} style={styles.arrowSlot}>
            <ChevronRight size={18} color={theme.primary} strokeWidth={ICON_STROKE} />
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <GroupedCard>
          <View style={styles.head}>
            <Text style={[styles.name, { color: theme.ink }]}>{`${model.periodShortTitle}收支概览`}</Text>
            <Text style={{ color: theme.inkMuted }}>{`单位 ${model.currency}`}</Text>
          </View>
          <View style={stackAmounts(width, fontScale, model.currency, [model.expenseMinor, model.netExpenseMinor, model.incomeMinor]) ? styles.stack : styles.columns}>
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
          <View style={stackAmounts(width, fontScale, model.currency, [model.monthlyMinor, model.annualMinor]) ? styles.stack : styles.columns}>
            <Metric label={model.subscriptionEstimate ? "月均折算（估算）" : "月均折算"} amountMinor={model.monthlyMinor} currency={model.currency} hidden={hidden} />
            <Metric label={model.subscriptionEstimate ? "全年折算（估算）" : "全年预计"} amountMinor={model.annualMinor} currency={model.currency} hidden={hidden} />
          </View>
          {model.subscriptionEstimate && <Text style={[styles.muted, { color: theme.inkMuted }]}>外币按内置参考汇率折算。</Text>}
          {model.subscriptions.length === 0 ? <Text style={[styles.muted, { color: theme.inkMuted }]}>还没有活跃订阅。</Text> : null}
          {model.subscriptions.map((item, index) => (
            <ListRow key={item.id} last={index === model.subscriptions.length - 1}>
              <View style={styles.row}>
                <View style={styles.grow}>
                  <Text style={[styles.name, { color: theme.ink }]}>{item.name}</Text>
                  {item.originalCharge ? <Text style={{ color: theme.inkMuted }}>
                    每期原价 {formatDisplayMoney(item.originalCharge.amountMinor, item.originalCharge.currency, hidden)}
                  </Text> : null}
                </View>
                <View>
                  <MoneyText amountMinor={item.monthlyMinor} currency={model.currency} hidden={hidden} showCurrency={false} align="right" />
                  {item.originalCharge ? <Text style={{ color: theme.inkMuted }}>月均折算估算</Text> : null}
                </View>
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
      <CustomRangeSheet
        visible={picking}
        startDate={ranged.startDate ?? `${current.year}-01-01`}
        endDate={ranged.endDate ?? `${current.year}-01-31`}
        today={model.today}
        onClose={() => setPicking(false)}
        onApply={(startDate, endDate) => {
          const range = tryNormalizeCustomRange(startDate, endDate);
          if (range === null) {
            return;
          }
          const year = Number(range.startDate.slice(0, 4));
          const month = Number(range.startDate.slice(5, 7));
          setSelection({
            mode: "custom_range",
            year,
            month,
            quarter: Math.floor((month - 1) / 3) + 1,
            startDate: range.startDate,
            endDate: range.endDate,
          });
        }}
      />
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
  period: { alignItems: "center", flexDirection: "row", marginTop: 6, minHeight: 44, paddingHorizontal: 12 },
  arrowSlot: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET, width: 44 },
  periodMid: { alignItems: "center", flex: 1, minHeight: MIN_TOUCH_TARGET, justifyContent: "center" },
  periodCapsule: { alignItems: "center", borderRadius: 16, flexDirection: "row", gap: 4, maxWidth: "100%", minHeight: 36, paddingHorizontal: 14 },
  periodTitle: { flexShrink: 1, fontSize: 15, fontVariant: tabularNums, fontWeight: typeRole.emphasis },
  content: { padding: 12, gap: 12 },
  head: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 12 },
  columns: { flexDirection: "row" },
  stack: { flexDirection: "column" },
  metric: { alignItems: "center", flexGrow: 1, flexBasis: "auto", gap: 4, paddingHorizontal: 6, paddingVertical: 12 },
  rule: { height: 1, marginHorizontal: 14 },
  section: { fontWeight: typeRole.emphasis, paddingHorizontal: 14, paddingTop: 10 },
  share: { gap: 4, paddingHorizontal: 14, paddingVertical: 6 },
  shareHead: { flexWrap: "wrap", alignItems: "center", flexDirection: "row", gap: 8 },
  track: { borderRadius: 3, height: 6, overflow: "hidden" },
  fill: { height: 6 },
  row: { flexWrap: "wrap", alignItems: "center", flexDirection: "row", gap: 8 },
  name: { fontWeight: typeRole.emphasis },
  grow: { flexGrow: 1, flexBasis: 92 },
  muted: { paddingBottom: 8, paddingHorizontal: 14 },
  shortcut: { alignItems: "center", flexDirection: "row", gap: 8 },
  shortcutCopy: { flex: 1 },
});
