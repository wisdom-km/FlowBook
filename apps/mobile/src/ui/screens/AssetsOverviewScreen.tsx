import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Eye, EyeOff } from "lucide-react-native";
import type { AppController } from "../../composition/appController";
import { BankBadge } from "../components/BankBadge";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import type { AssetGroupModel, AssetsScreenModel, ScreenFailure } from "../model/core5Models";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, typeRole, workspaceTheme } from "../tokens/tokens";

interface AssetsOverviewScreenProps {
  readonly controller: AppController;
  readonly model: AssetsScreenModel | ScreenFailure | null;
  readonly onChange: () => void;
  readonly onOpenAccount: (accountId: string) => void;
  readonly onOpenLending: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenAdd: () => void;
}

export function AssetsOverviewScreen(props: AssetsOverviewScreenProps) {
  const workspace = props.controller.currentWorkspace();
  const theme = workspaceTheme(workspace?.type ?? "personal");
  const [open, setOpen] = useState<Readonly<Record<string, boolean>>>({
    liquid: true,
    valuation: true,
    receivable: true,
    liability: true,
  });
  if (props.model === null) {
    return (
      <View style={styles.screen}>
        <Text style={styles.muted}>正在读取资产</Text>
      </View>
    );
  }
  if (!props.model.ok) {
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>资产没有打开</Text>
        <Text selectable style={styles.warn}>{`${props.model.message} ${props.model.requestId}`}</Text>
      </View>
    );
  }
  const model = props.model;
  const hidden = props.controller.privacyHidden();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.toolbar}>
        <Pressable accessibilityRole="button" accessibilityLabel="设置" onPress={props.onOpenSettings} style={styles.eye}>
          <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>设置</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="添加账户" onPress={props.onOpenAdd} style={styles.eye}>
          <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>添加账户</Text>
        </Pressable>
      </View>
      <View style={styles.hero}>
        <Text style={styles.muted}>净资产</Text>
        <MoneyText amountMinor={model.netWorthMinor} currency={model.currency} hidden={hidden} size="hero" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hidden ? "显示金额" : "隐藏金额"}
          onPress={() => {
            props.controller.setPrivacyHidden(!hidden);
            props.onChange();
          }}
          style={styles.eye}
        >
          {hidden ? <EyeOff color={theme.primary} size={22} strokeWidth={ICON_STROKE} /> : <Eye color={theme.primary} size={22} strokeWidth={ICON_STROKE} />}
        </Pressable>
      </View>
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
      {model.phase === "empty" ? <Text style={styles.muted}>还没有账户。</Text> : null}
      {model.groups.map((group) => (
        <GroupSection
          key={group.kind}
          group={group}
          expanded={open[group.kind] !== false}
          hidden={hidden}
          onToggle={() => setOpen((value) => ({ ...value, [group.kind]: value[group.kind] === false }))}
          onOpenAccount={props.onOpenAccount}
        />
      ))}
    </ScrollView>
  );
}

function Column(props: {
  readonly label: string;
  readonly amountMinor: number;
  readonly currency: AssetsScreenModel["currency"];
  readonly hidden: boolean;
}) {
  return (
    <View style={styles.column}>
      <Text style={styles.muted}>{props.label}</Text>
      <MoneyText amountMinor={props.amountMinor} currency={props.currency} hidden={props.hidden} />
    </View>
  );
}

function GroupSection(props: {
  readonly group: AssetGroupModel;
  readonly expanded: boolean;
  readonly hidden: boolean;
  readonly onToggle: () => void;
  readonly onOpenAccount: (accountId: string) => void;
}) {
  return (
    <View style={styles.group}>
      <Pressable accessibilityRole="button" onPress={props.onToggle} style={styles.groupHead}>
        <Text style={styles.title}>{props.expanded ? props.group.title : `${props.group.title}（已折叠）`}</Text>
        <Text style={styles.muted}>{props.group.totalLabel}</Text>
      </Pressable>
      {props.expanded ? (
        <GroupedCard>
          {props.group.accounts.length === 0 ? <Text style={styles.empty}>这一层还没有账户</Text> : null}
          {props.group.accounts.map((account, index) => (
            <ListRow
              key={account.id}
              last={index === props.group.accounts.length - 1}
              onPress={() => props.onOpenAccount(account.id)}
            >
              <View style={styles.row}>
                <BankBadge bankPresetCode={account.bankPresetCode} />
                <View style={styles.rowText}>
                  <Text style={styles.name}>{account.name}</Text>
                  <Text style={styles.muted}>{account.tail}</Text>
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
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { padding: 16 },
  toolbar: { flexDirection: "row", justifyContent: "space-between" },
  hero: { alignItems: "center", marginBottom: 12 },
  title: { color: color.ink, fontSize: 16, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted, marginTop: 4 },
  warn: { color: color.danger, marginTop: 8 },
  eye: { alignItems: "center", justifyContent: "center", minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET },
  columns: { flexDirection: "row", marginBottom: 12 },
  column: { flex: 1, alignItems: "center" },
  group: { marginTop: 12 },
  groupHead: { justifyContent: "center", marginBottom: 8, minHeight: MIN_TOUCH_TARGET },
  empty: { color: color.inkMuted, padding: 12 },
  row: { alignItems: "center", flexDirection: "row", gap: 10 },
  rowText: { flex: 1 },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
});
