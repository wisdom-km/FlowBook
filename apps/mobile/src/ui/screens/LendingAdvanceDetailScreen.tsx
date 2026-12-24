import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import type { LendingBoardModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

interface LendingAdvanceDetailScreenProps {
  readonly controller: AppController;
  readonly focus: "loans" | "advances";
  readonly reloadKey: number;
  readonly onClose: () => void;
  readonly onChange: () => void;
}

export function LendingAdvanceDetailScreen(props: LendingAdvanceDetailScreenProps) {
  const theme = useAppTheme();
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const [mode, setMode] = useState(props.focus);
  const [model, setModel] = useState<LendingBoardModel | ScreenFailure | null>(null);
  const [amounts, setAmounts] = useState<Readonly<Record<string, string>>>({});
  const [cashId, setCashId] = useState(props.controller.accountChoices().find((item) => item.groupKind === "liquid" && item.includeInNetWorth)?.id ?? "");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [badDebtId, setBadDebtId] = useState<string | null>(null);
  const [badDebtText, setBadDebtText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  function reload(): void {
    setModel(props.controller.lendingBoard());
  }
  useEffect(() => {
    reload();
  }, [props.controller, props.reloadKey]);
  if (model === null) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <ScreenNotice title="正在读取借贷与垫付" />
      </View>
    );
  }
  if (!model.ok) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <ScreenNotice title="借贷与垫付没有打开" detail={model.message} requestId={model.requestId} />
      </View>
    );
  }
  const hidden = props.controller.privacyHidden();
  const choices = props.controller.accountChoices();
  const field = [styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }];
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.title, { color: theme.ink }]}>借贷与垫付</Text>
        <View style={styles.pills}>
          <Pressable accessibilityRole="button" onPress={() => setMode("loans")} style={[styles.pill, { backgroundColor: mode === "loans" ? theme.primary : theme.card, borderColor: mode === "loans" ? theme.primary : theme.border }]}>
            <Text style={[styles.pillText, { color: mode === "loans" ? theme.onPrimary : theme.ink }]}>借贷</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setMode("advances")} style={[styles.pill, { backgroundColor: mode === "advances" ? theme.primary : theme.card, borderColor: mode === "advances" ? theme.primary : theme.border }]}>
            <Text style={[styles.pillText, { color: mode === "advances" ? theme.onPrimary : theme.ink }]}>垫付核销</Text>
          </Pressable>
        </View>
        {notice !== null ? <Text selectable style={styles.warn}>{notice}</Text> : null}
        {mode === "loans" ? (
          model.loans.length === 0 ? <ScreenNotice title="还没有借出或借入" /> : (
            <GroupedCard>
              {model.loans.map((loan, index) => (
                <ListRow key={loan.entryId} last={index === model.loans.length - 1}>
                  <Text style={[styles.name, { color: theme.ink }]}>{`${loan.kind === "lending" ? "借出" : "借入"} · ${loan.description}`}</Text>
                  <Text style={{ color: theme.inkMuted }}>{`本金 ${formatDisplayMoney(loan.principalMinor, loan.currency, hidden)} · 已还 ${formatDisplayMoney(loan.repaidMinor, loan.currency, hidden)}`}</Text>
                  <MoneyText amountMinor={loan.openMinor} currency={loan.currency} hidden={hidden} />
                  <TextInput
                    value={amounts[loan.entryId] ?? ""}
                    onChangeText={(value) => setAmounts((current) => ({ ...current, [loan.entryId]: value }))}
                    keyboardType="decimal-pad"
                    placeholder="分批还款金额"
                    placeholderTextColor={theme.inkSubtle}
                    style={field}
                  />
                  <SecondaryButton
                    kind={kind}
                    label="记还款"
                    onPress={() => {
                      const saved = props.controller.repayLoan({
                        entryId: loan.entryId,
                        amountText: amounts[loan.entryId] ?? "",
                        cashAccountId: cashId,
                      });
                      setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
                      if (saved.posted) {
                        reload();
                        props.onChange();
                      }
                    }}
                  />
                  {loan.kind === "lending" ? (
                    <Pressable accessibilityRole="button" onPress={() => {
                      setBadDebtText(openAmountText(loan.openMinor, loan.currency));
                      setBadDebtId(loan.entryId);
                    }} style={styles.hit}>
                      <Text style={styles.danger}>转坏账</Text>
                    </Pressable>
                  ) : null}
                </ListRow>
              ))}
            </GroupedCard>
          )
        ) : model.advances.length === 0 ? <ScreenNotice title="没有未结清的个人垫付" /> : (
          <GroupedCard>
            {model.advances.map((item, index) => {
              const on = selected.has(item.personalEntryId);
              return (
                <ListRow
                  key={item.personalEntryId}
                  last={index === model.advances.length - 1}
                  onPress={() => {
                    setSelected((current) => {
                      const next = new Set(current);
                      if (next.has(item.personalEntryId)) {
                        next.delete(item.personalEntryId);
                      } else {
                        next.add(item.personalEntryId);
                      }
                      return next;
                    });
                  }}
                >
                  <Text style={[styles.name, { color: theme.ink }]}>{`${on ? "已选" : "未选"} · ${item.description}`}</Text>
                  <MoneyText amountMinor={item.amountMinor} currency={item.currency} hidden={hidden} />
                </ListRow>
              );
            })}
          </GroupedCard>
        )}
        {mode === "loans" ? (
          <View style={styles.pills}>
            {choices.filter((item) => item.groupKind === "liquid" && item.includeInNetWorth).map((item) => {
              const on = cashId === item.id;
              return (
                <Pressable key={item.id} accessibilityRole="button" onPress={() => setCashId(item.id)} style={[styles.pill, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                  <Text style={[styles.pillText, { color: on ? theme.onPrimary : theme.ink }]}>{item.name}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <PrimaryButton
            kind={kind}
            label="打包核销"
            disabled={selected.size === 0}
            onPress={() => {
              const saved = props.controller.settleAdvances({ personalEntryIds: [...selected] });
              setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
              if (saved.posted) {
                setSelected(new Set());
                reload();
                props.onChange();
              }
            }}
          />
        )}
      </ScrollView>
      <FlowBottomSheet visible={badDebtId !== null} onClose={() => setBadDebtId(null)}>
        <Text style={[styles.title, { color: theme.ink }]}>确认转坏账</Text>
        <Text style={{ color: theme.inkMuted }}>未结部分转出净资产。原借出分录保留。</Text>
        <TextInput
          value={badDebtText}
          onChangeText={setBadDebtText}
          keyboardType="decimal-pad"
          placeholder="坏账金额"
          placeholderTextColor={theme.inkSubtle}
          style={field}
        />
        <PrimaryButton
          kind={kind}
          label="确认转坏账"
          onPress={() => {
            if (badDebtId === null) {
              return;
            }
            const saved = props.controller.writeOffLoan({ entryId: badDebtId, amountText: badDebtText });
            setBadDebtId(null);
            setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
            if (saved.posted) {
              reload();
              props.onChange();
            }
          }}
        />
      </FlowBottomSheet>
    </KeyboardSafeView>
  );
}

function openAmountText(minor: number, currency: string): string {
  if (currency === "JPY") {
    return String(minor);
  }
  const abs = Math.abs(minor);
  const sign = minor < 0 ? "-" : "";
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, gap: 10 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  title: { fontSize: 22, fontWeight: typeRole.emphasis },
  name: { fontWeight: typeRole.emphasis },
  warn: { color: color.danger },
  danger: { color: color.danger, fontWeight: typeRole.emphasis },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { borderRadius: radius.pill, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  pillText: { fontWeight: typeRole.emphasis },
  input: { borderRadius: radius.thumb, borderWidth: 1, marginVertical: 6, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
});
