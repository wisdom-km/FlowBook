import { useWindowDimensions } from "react-native";
import { stackAmounts } from "../tokens/moneyFormat";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronRight, Eye, EyeOff, Plus } from "lucide-react-native";
import type { CurrencyCode } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { SegmentedControl } from "../components/SegmentedControl";
import type { AssetGroupModel, AssetsScreenModel, ScreenFailure } from "../model/core5Models";
import { currencyMarkOf } from "../tokens/currencyPalette";
import { formatDisplayMoney, formatNumberOnly } from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, tabularNums, typeRole } from "../tokens/tokens";

interface AssetsOverviewScreenProps {
  readonly controller: AppController;
  readonly model: AssetsScreenModel | ScreenFailure | null;
  readonly onChange: () => void;
  readonly onOpenAccount: (accountId: string) => void;
  readonly onOpenLending: () => void;
  readonly onOpenAdd: () => void;
  readonly onOpenAddValuation: () => void;
}

function accountHint(cardLast4: string | null, currency: string, base: string): string | null {
  const tailed = cardLast4 !== null && cardLast4.length > 0;
  if (!tailed && currency === base) {
    return null;
  }
  if (tailed && currency === base) {
    return `尾号 ${cardLast4}`;
  }
  return tailed ? `尾号 ${cardLast4} · ${currency}` : currency;
}

export function AssetsOverviewScreen(props: AssetsOverviewScreenProps) {
  const {width, fontScale} = useWindowDimensions();
  const theme = useAppTheme();
  const [open, setOpen] = useState<Readonly<Record<string, boolean>>>({ liquid: true, valuation: true, receivable: true, liability: true });
  const [split, setSplit] = useState(false);
  if (props.model === null) {
    return <View style={[styles.screen, { backgroundColor: theme.canvas }]}><Text style={{ color: theme.inkMuted }}>正在读取资产</Text></View>;
  }
  if (!props.model.ok) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <Text style={[styles.title, { color: theme.ink }]}>资产没有打开</Text>
        <Text selectable style={styles.warn}>{`${props.model.message} ${props.model.requestId}`}</Text>
      </View>
    );
  }
  const model = props.model;
  const hidden = props.controller.privacyHidden();
  return (
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
    <ScreenTopBar backgroundColor={theme.card}
      title="资产"
      right={(
        <Pressable accessibilityRole="button" accessibilityLabel="添加账户" onPress={props.onOpenAdd} style={styles.iconHit}>
          <Plus color={theme.ink} size={22} strokeWidth={ICON_STROKE} />
        </Pressable>
      )}
    />
    <ScrollView contentContainerStyle={styles.content}>
      <GroupedCard>
        <View style={styles.hero}>
          <View style={styles.heroLabel}>
            <Text style={{ color: theme.inkMuted }}>{`净资产 (折合 ${model.currency})`}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={hidden ? "显示金额" : "隐藏金额"} hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }} onPress={() => { props.controller.setPrivacyHidden(!hidden); props.onChange(); }}>
              {hidden ? <EyeOff color={theme.primary} size={18} strokeWidth={ICON_STROKE} /> : <Eye color={theme.primary} size={18} strokeWidth={ICON_STROKE} />}
            </Pressable>
          </View>
          <View style={{paddingHorizontal:12}}>
            <MoneyText amountMinor={model.netWorthMinor} currency={model.currency} hidden={hidden} size="hero" showCurrency={false} />
          </View>
          <View style={styles.segment}>
            <SegmentedControl
              options={[{ id: "base", label: "折合主币" }, { id: "split", label: "分币种" }]}
              value={split ? "split" : "base"}
              onChange={(value) => setSplit(value === "split")}
            />
          </View>
          {model.fxNote.length > 0 ? <Text style={[styles.fx, { color: theme.inkMuted }]}>{model.fxNote}</Text> : null}
          <View style={styles.currencyList}>
            {model.currencyTotals.map((row) => (
              <CurrencyLine
                key={row.currency}
                currency={row.currency}
                nativeMinor={row.nativeMinor}
                baseEquivalentMinor={row.baseEquivalentMinor}
                base={model.currency}
                hidden={hidden}
                split={split}
              />
            ))}
          </View>
          <View style={[styles.hairline, { backgroundColor: theme.border }]} />
          <View style={stackAmounts(width, fontScale, model.currency, [model.assetMinor, model.liabilityMinor]) ? styles.stack : styles.grid}>
            <Metric label="总资产" amountMinor={model.assetMinor} currency={model.currency} hidden={hidden} />
            <Metric label="总负债" amountMinor={model.liabilityMinor} currency={model.currency} hidden={hidden} />
          </View>
          <View style={stackAmounts(width, fontScale, model.currency, [model.borrowedMinor, model.lentMinor]) ? styles.stack : styles.grid}>
            <Pressable accessibilityRole="button" accessibilityLabel="总借入" onPress={props.onOpenLending} style={styles.metricHit}>
              <Metric label="总借入" amountMinor={model.borrowedMinor} currency={model.currency} hidden={hidden} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="总借出" onPress={props.onOpenLending} style={styles.metricHit}>
              <Metric label="总借出" amountMinor={model.lentMinor} currency={model.currency} hidden={hidden} />
            </Pressable>
          </View>
        </View>
      </GroupedCard>
      {model.groups.map((group) => (
        <GroupSection
          key={group.kind}
          group={group}
          base={model.currency}
          expanded={open[group.kind] !== false}
          hidden={hidden}
          onToggle={() => setOpen((value) => ({ ...value, [group.kind]: value[group.kind] === false }))}
          onOpenAccount={props.onOpenAccount}
          onOpenAdd={props.onOpenAdd}
          onOpenAddValuation={props.onOpenAddValuation}
          onOpenLending={props.onOpenLending}
        />
      ))}
    </ScrollView>
    </View>
  );
}

function CurrencyLine(props: {
  readonly currency: CurrencyCode;
  readonly nativeMinor: number;
  readonly baseEquivalentMinor: number;
  readonly base: CurrencyCode;
  readonly hidden: boolean;
  readonly split: boolean;
}) {
  const theme = useAppTheme();
  const mark = currencyMarkOf(props.currency);
  const native = formatNumberOnly(props.nativeMinor, props.currency, props.hidden);
  const equated = formatNumberOnly(props.baseEquivalentMinor, props.base, props.hidden);
  const primary = props.split ? native : props.currency === props.base ? equated : "≈ " + equated + " " + props.base;
  return (
    <View style={[styles.currencyCard, { backgroundColor: theme.surfaceSubtle }]}>
      <View style={styles.currencyMark}>
        <View style={[styles.badge, { backgroundColor: mark.bg }]}>
          <Text style={{ color: mark.ink, fontSize: mark.glyph.length > 1 ? 10 : 13, fontWeight: "700" }}>{mark.glyph}</Text>
        </View>
        <Text style={[styles.codeName, { color: theme.ink }]}>{`${props.currency} ${mark.zh}`}</Text>
      </View>
      <View style={styles.amountCol}>
        <Text style={[styles.primaryAmount, { color: theme.ink }]}>{primary}</Text>
      </View>
    </View>
  );
}

function Metric(props: { readonly label: string; readonly amountMinor: number; readonly currency: CurrencyCode; readonly hidden: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={styles.metric}>
      <Text style={{ color: theme.inkMuted, textAlign: "center" }}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} showCurrency={false} align="center" size="metric" />
    </View>
  );
}

function GroupSection(props: {
  readonly group: AssetGroupModel;
  readonly base: CurrencyCode;
  readonly expanded: boolean;
  readonly hidden: boolean;
  readonly onToggle: () => void;
  readonly onOpenAccount: (accountId: string) => void;
  readonly onOpenAdd: () => void;
  readonly onOpenAddValuation: () => void;
  readonly onOpenLending: () => void;
}) {
  const theme = useAppTheme();
  if (props.group.accounts.length === 0) {
    const lending = props.group.kind === "receivable" || props.group.kind === "liability";
    return (
      <View style={styles.group}>
        <GroupedCard>
          <ListRow last onPress={lending ? props.onOpenLending : props.group.kind === "valuation" ? props.onOpenAddValuation : props.onOpenAdd}>
            <View style={styles.groupHead}>
              <Text style={[styles.name, { color: theme.ink }]}>{props.group.title}</Text>
              <Text style={{ color: theme.ink, fontVariant: tabularNums }}>{formatNumberOnly(props.group.totalMinor, props.base, props.hidden)}</Text>
              <ChevronRight color={theme.inkSubtle} size={16} strokeWidth={ICON_STROKE} />
            </View>
          </ListRow>
        </GroupedCard>
      </View>
    );
  }
  return (
    <View style={styles.group}>
      <Pressable accessibilityRole="button" onPress={props.onToggle} style={styles.groupHead}>
        <Text style={[styles.name, { color: theme.ink }]}>{props.group.title}</Text>
        <Text style={{ color: theme.inkMuted, fontVariant: tabularNums }}>{formatNumberOnly(props.group.totalMinor, props.base, props.hidden)}</Text>
        {props.expanded ? <ChevronDown color={theme.inkSubtle} size={16} strokeWidth={ICON_STROKE} /> : <ChevronRight color={theme.inkSubtle} size={16} strokeWidth={ICON_STROKE} />}
      </Pressable>
      {props.expanded ? (
        <GroupedCard>
          {props.group.accounts.map((account, index) => {
            const hint = accountHint(account.cardLast4, account.currency, props.base);
            return (
              <ListRow key={account.id} last={index === props.group.accounts.length - 1} onPress={() => props.onOpenAccount(account.id)}>
                <View style={styles.row}>
                  <BankBadge bankPresetCode={account.bankPresetCode} />
                  <View style={styles.rowText}>
                    <Text style={[styles.accountName, { color: theme.ink }]}>{account.name}</Text>
                    {hint !== null ? <Text style={{ color: theme.inkMuted }}>{hint}</Text> : null}
                  </View>
                  <View style={styles.amountCol}>
                    <MoneyText amountMinor={account.amountMinor} currency={account.currency} hidden={props.hidden} />
                    {account.currency !== props.base ? <Text style={[styles.approx, { color: theme.inkMuted }]}>{`≈ ${formatDisplayMoney(account.baseEquivalentMinor, props.base, props.hidden, "neutral")}`}</Text> : null}
                  </View>
                </View>
              </ListRow>
            );
          })}
        </GroupedCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, gap: 12 },
  title: { fontSize: 20, fontWeight: typeRole.emphasis },
  iconHit: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  hero: { paddingBottom: 8, paddingTop: 14 },
  heroLabel: { alignItems: "center", flexDirection: "row", gap: 6, justifyContent: "center" },
  segment: { alignSelf: "center", marginTop: 10, width: 210 },
  fx: { fontSize: 12, fontVariant: tabularNums, marginTop: 8, textAlign: "center" },
  currencyList: { gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  currencyCard: {
    alignItems: "center",
    borderRadius: 14,
    flexDirection: "row",
    flexWrap: "wrap", gap: 6,
    justifyContent: "space-between",
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  currencyMark: { alignItems: "center", flexGrow: 1, minWidth: 116, flexDirection: "row", gap: 8 },
  badge: { alignItems: "center", borderRadius: 14, height: 28, justifyContent: "center", width: 28 },
  codeName: { flexShrink: 1, fontWeight: "700" },
  primaryAmount: { fontVariant: tabularNums, fontWeight: "700", textAlign: "right" },
  hairline: { height: 1, marginHorizontal: 12, marginTop: 4 },
  grid: { flexDirection: "row" },
  stack: { flexDirection: "column" },
  metric: { flexGrow: 1, flexBasis: "auto", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, gap: 4 },
  metricHit: { flexGrow: 1, flexBasis: "auto" },
  warn: { color: color.danger, marginTop: 8 },
  group: { gap: 8 },
  groupHead: { flexWrap: "wrap", alignItems: "center", flexDirection: "row", gap: 8, minHeight: MIN_TOUCH_TARGET },
  row: { flexWrap: "wrap", alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flexGrow: 1, flexBasis: 98, gap: 3 },
  accountName: { fontSize: 16, fontWeight: typeRole.emphasis },
  amountCol: { alignItems: "flex-end", gap: 3, maxWidth: "100%", marginLeft: "auto" },
  approx: { fontVariant: tabularNums, textAlign: "right" },
  name: { flexGrow: 1, minWidth: 72, fontWeight: typeRole.emphasis },
});
