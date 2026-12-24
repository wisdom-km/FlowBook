import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Eye, EyeOff, Plus } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { ChoiceChip } from "../components/ChoiceChip";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import type { AssetGroupModel, AssetsScreenModel, ScreenFailure } from "../model/core5Models";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, tabularNums, typeRole } from "../tokens/tokens";

interface AssetsOverviewScreenProps {
  readonly controller: AppController;
  readonly model: AssetsScreenModel | ScreenFailure | null;
  readonly onChange: () => void;
  readonly onOpenAccount: (accountId: string) => void;
  readonly onOpenLending: () => void;
  readonly onOpenAdd: () => void;
}

export function AssetsOverviewScreen(props: AssetsOverviewScreenProps) {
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
    <ScrollView style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}>
      <View style={styles.toolbar}>
        <View style={styles.eye} />
        <Text style={[styles.title, { color: theme.ink }]}>资产</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="添加账户" onPress={props.onOpenAdd} style={styles.eye}>
          <Plus color={theme.ink} size={22} strokeWidth={ICON_STROKE} />
        </Pressable>
      </View>
      <View style={styles.segment}>
        <ChoiceChip label="折合主币" selected={!split} onPress={() => setSplit(false)} />
        <ChoiceChip label="分币种" selected={split} onPress={() => setSplit(true)} />
      </View>
      {model.fxNote.length > 0 ? <Text style={[styles.note, { color: theme.inkMuted }]}>{model.fxNote}</Text> : null}
      {split ? (
        <View style={styles.stack}>
          {model.currencyTotals.map((row) => (
            <View key={row.currency} style={[styles.fxCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={{ color: theme.inkMuted }}>{row.currency}</Text>
              <MoneyText amountMinor={row.nativeMinor} currency={row.currency} hidden={hidden} showCurrency={false} size="section" />
              {row.currency !== model.currency ? <Text style={{ color: theme.inkSubtle, fontVariant: tabularNums }}>{`≈ ${formatDisplayMoney(row.baseEquivalentMinor, model.currency, hidden, "neutral")}`}</Text> : null}
            </View>
          ))}
        </View>
      ) : (
        <>
          <View style={[styles.hero, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.note, { color: theme.inkMuted }]}>{`净资产 (折合 ${model.currency})`}</Text>
            <MoneyText amountMinor={model.netWorthMinor} currency={model.currency} hidden={hidden} size="hero" showCurrency={false} />
            <Pressable accessibilityRole="button" accessibilityLabel={hidden ? "显示金额" : "隐藏金额"} onPress={() => { props.controller.setPrivacyHidden(!hidden); props.onChange(); }} style={styles.eye}>
              {hidden ? <EyeOff color={theme.primary} size={22} strokeWidth={ICON_STROKE} /> : <Eye color={theme.primary} size={22} strokeWidth={ICON_STROKE} />}
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {model.currencyTotals.map((row) => (
              <View key={row.currency} style={[styles.fxCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={{ color: theme.inkMuted }}>{row.currency}</Text>
                <MoneyText amountMinor={row.nativeMinor} currency={row.currency} hidden={hidden} showCurrency={false} />
              </View>
            ))}
          </ScrollView>
        </>
      )}
      <View style={styles.columns}>
        <Column label="总资产" amountMinor={model.assetMinor} currency={model.currency} hidden={hidden} />
        <Column label="总负债" amountMinor={model.liabilityMinor} currency={model.currency} hidden={hidden} />
      </View>
      <GroupedCard>
        <View style={styles.columns}>
          <Pressable accessibilityRole="button" accessibilityLabel="总借入" onPress={props.onOpenLending} style={styles.column}>
            <Column label="总借入" amountMinor={model.borrowedMinor} currency={model.currency} hidden={hidden} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="总借出" onPress={props.onOpenLending} style={styles.column}>
            <Column label="总借出" amountMinor={model.lentMinor} currency={model.currency} hidden={hidden} />
          </Pressable>
        </View>
      </GroupedCard>
      {model.phase === "empty" ? <Text style={{ color: theme.inkMuted }}>还没有账户。</Text> : null}
      {model.groups.map((group) => (
        <GroupSection
          key={group.kind}
          group={group}
          base={model.currency}
          expanded={open[group.kind] !== false}
          hidden={hidden}
          onToggle={() => setOpen((value) => ({ ...value, [group.kind]: value[group.kind] === false }))}
          onOpenAccount={props.onOpenAccount}
        />
      ))}
    </ScrollView>
  );
}

function Column(props: { readonly label: string; readonly amountMinor: number; readonly currency: AssetsScreenModel["currency"]; readonly hidden: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={styles.column}>
      <Text style={{ color: theme.inkMuted }}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} showCurrency={false} />
    </View>
  );
}

function GroupSection(props: {
  readonly group: AssetGroupModel;
  readonly base: AssetsScreenModel["currency"];
  readonly expanded: boolean;
  readonly hidden: boolean;
  readonly onToggle: () => void;
  readonly onOpenAccount: (accountId: string) => void;
}) {
  const theme = useAppTheme();
  return (
    <View style={styles.group}>
      <Pressable accessibilityRole="button" onPress={props.onToggle} style={styles.groupHead}>
        <Text style={[styles.title, { color: theme.ink }]}>{props.expanded ? props.group.title : `${props.group.title}（已折叠）`}</Text>
      </Pressable>
      {props.expanded ? (
        <GroupedCard>
          {props.group.accounts.length === 0 ? <Text style={[styles.empty, { color: theme.inkMuted }]}>这一层还没有账户</Text> : null}
          {props.group.accounts.map((account, index) => (
            <ListRow key={account.id} last={index === props.group.accounts.length - 1} onPress={() => props.onOpenAccount(account.id)}>
              <View style={styles.row}>
                <BankBadge bankPresetCode={account.bankPresetCode} />
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: theme.ink }]}>{account.name}</Text>
                  <Text style={{ color: theme.inkMuted }}>{account.tail}</Text>
                  {account.currency !== props.base ? <Text style={{ color: theme.inkMuted, fontVariant: tabularNums }}>{`≈ ${formatDisplayMoney(account.baseEquivalentMinor, props.base, props.hidden, "neutral")}`}</Text> : null}
                </View>
                <MoneyText amountMinor={account.amountMinor} currency={account.currency} hidden={props.hidden} />
              </View>
            </ListRow>
          ))}
        </GroupedCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12 },
  toolbar: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  title: { fontSize: 18, fontWeight: typeRole.emphasis },
  segment: { flexDirection: "row", gap: 8, marginTop: 8 },
  note: { marginTop: 6, textAlign: "center" },
  chips: { gap: 8, paddingVertical: 8 },
  stack: { gap: 8, marginBottom: 12 },
  fxCard: { borderRadius: 14, borderWidth: 1, minWidth: 120, padding: 10 },
  hero: { alignItems: "center", borderRadius: 16, borderWidth: 1, marginBottom: 12, paddingVertical: 12 },
  warn: { color: color.danger, marginTop: 8 },
  eye: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  columns: { flexDirection: "row", marginBottom: 12 },
  column: { alignItems: "center", flex: 1 },
  group: { marginTop: 12 },
  groupHead: { justifyContent: "center", marginBottom: 8, minHeight: MIN_TOUCH_TARGET },
  empty: { padding: 12 },
  row: { alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flex: 1 },
  name: { fontWeight: typeRole.emphasis },
});
