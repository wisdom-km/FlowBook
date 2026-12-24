import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Check } from "lucide-react-native";
import type { AccountChoice, AppController } from "../../composition/appController";
import { EXPENSE_CHIPS, INCOME_CHIPS, fundingChoices, transitionAccountId } from "../../composition/manualEntryChoices";
import { BankBadge } from "../components/BankBadge";
import { PrimaryButton } from "../components/FlowButtons";
import { FlowTextField } from "../components/FlowTextField";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { EntryKindName } from "../model/dailyModels";
import { useAppTheme } from "../tokens/ThemeContext";
import { ICON_STROKE, MIN_TOUCH_TARGET, OPEN_FONT, color, radius, tabularNums, typeRole } from "../tokens/tokens";

const KINDS: readonly { id: EntryKindName; label: string }[] = [
  { id: "expense", label: "支出" },
  { id: "income", label: "收入" },
  { id: "transfer", label: "转账" },
  { id: "lending", label: "借出" },
  { id: "borrowing", label: "借入" },
];

const TEMPLATES: readonly { label: string; kind: EntryKindName; description: string }[] = [
  { label: "午饭", kind: "expense", description: "午饭" },
  { label: "工资", kind: "income", description: "工资" },
  { label: "内部转账", kind: "transfer", description: "内部转账" },
  { label: "借出", kind: "lending", description: "借出" },
];

interface ManualEntryFormScreenProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onPosted: () => void;
}

export function ManualEntryFormScreen(props: ManualEntryFormScreenProps) {
  const workspace = props.controller.currentWorkspace();
  const theme = useAppTheme();
  const choices = props.controller.accountChoices();
  const funding = fundingChoices(choices);
  const [kind, setKind] = useState<EntryKindName>("expense");
  const [description, setDescription] = useState("");
  const [chip, setChip] = useState("餐饮");
  const [amountText, setAmountText] = useState("");
  const [settledText, setSettledText] = useState("");
  const [txDate, setTxDate] = useState(todayText());
  const [paymentAccountId, setPaymentAccountId] = useState(funding[0]?.id ?? "");
  const [otherAccountId, setOtherAccountId] = useState(funding.find((item) => item.id !== funding[0]?.id)?.id ?? "");
  const [rateText, setRateText] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const payment = funding.find((item) => item.id === paymentAccountId) ?? choices.find((item) => item.id === paymentAccountId);
  const categoryKind = kind === "income" ? "income" : "expense";
  const resolvedOther = kind === "expense" || kind === "income" ? transitionAccountId(choices, categoryKind) : otherAccountId;
  const other = choices.find((item) => item.id === resolvedOther);
  const cross = payment !== undefined && other !== undefined && payment.currency !== other.currency;
  const chips = kind === "income" ? INCOME_CHIPS : EXPENSE_CHIPS;
  useEffect(() => {
    if (!cross || amountText.trim().length === 0 || settledText.trim().length === 0) {
      setRateText(null);
      return;
    }
    const preview = props.controller.previewRate({ kind, amountText, settledText, paymentAccountId, otherAccountId: resolvedOther });
    setRateText(preview.ok ? preview.rateLabel : null);
    if (!preview.ok) {
      setNotice(`${preview.message} ${preview.requestId}`);
    }
  }, [props.controller, cross, kind, amountText, settledText, paymentAccountId, resolvedOther]);
  if (workspace === null) {
    return <ScreenNotice title="还没有账本" detail="先建立个人或公司账本。" />;
  }
  const counterpartyLabel = kind === "transfer" ? "转入账户" : "借贷本金账户";
  return (
    <KeyboardSafeView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>手动记一笔</Text>
        <Text style={styles.muted}>语音请用系统输入法。分类在后台入账，不展示内部过渡户。</Text>
        <View style={styles.segment}>
          {KINDS.map((item) => {
            const on = kind === item.id;
            return (
              <Pressable key={item.id} accessibilityRole="button" onPress={() => {
                setKind(item.id);
                if (item.id === "income") {
                  setChip("工资");
                } else if (item.id === "expense") {
                  setChip("餐饮");
                }
              }} style={[styles.segmentItem, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border, borderWidth: 1 }]}>
                <Text style={[styles.segmentText, { color: on ? theme.onPrimary : theme.ink }]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.templates}>
          {TEMPLATES.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              onPress={() => {
                setKind(item.kind);
                setDescription(item.description);
                if (item.kind === "income") {
                  setChip("工资");
                } else if (item.kind === "expense") {
                  setChip("餐饮");
                }
              }}
              style={[styles.template, { borderColor: theme.primary }]}
            >
              <Text style={styles.segmentText}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={styles.amountCard}>
          <Text style={[styles.currency, { color: theme.primary }]}>{payment?.currency ?? workspace.baseCurrency}</Text>
          <TextInput
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor={color.inkSubtle}
            style={styles.amount}
          />
        </View>
        {funding.length === 0 ? <ScreenNotice title="还没有收付账户" detail="先在资产里添加计入净资产的真实账户。" /> : null}
        <Text style={styles.label}>收付账户</Text>
        <View style={styles.stack}>
          {funding.map((item) => (
            <AccountRow key={item.id} item={item} selected={item.id === paymentAccountId} tint={theme.primary} onPress={() => setPaymentAccountId(item.id)} />
          ))}
        </View>
        {kind === "expense" || kind === "income" ? (
          <>
            <Text style={styles.label}>{kind === "income" ? "收入分类" : "支出分类"}</Text>
            <View style={styles.chips}>
              {chips.map((item) => {
                const on = chip === item;
                return (
                  <Pressable key={item} accessibilityRole="button" onPress={() => { setChip(item); setDescription(item); }} style={[styles.chip, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
                    <Text style={[styles.segmentText, { color: on ? theme.onPrimary : theme.ink }]}>{item}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : (
          <>
            <Text style={styles.label}>{counterpartyLabel}</Text>
            <View style={styles.stack}>
              {funding.filter((item) => item.id !== paymentAccountId).map((item) => (
                <AccountRow key={item.id} item={item} selected={item.id === otherAccountId} tint={theme.primary} onPress={() => setOtherAccountId(item.id)} />
              ))}
            </View>
          </>
        )}
        <FlowTextField label="日期" value={txDate} onChangeText={setTxDate} placeholder="YYYY-MM-DD" />
        <FlowTextField label="备注" value={description} onChangeText={setDescription} placeholder="这笔是什么" />
        {cross ? (
          <>
            <FlowTextField label={kind === "transfer" ? "实际转出" : "实际扣款"} value={settledText} onChangeText={setSettledText} keyboardType="decimal-pad" placeholder="实扣或实到金额" />
            <Text style={styles.muted}>{rateText === null ? "填写两边金额后显示锁定汇率" : `锁定汇率 ${rateText}`}</Text>
          </>
        ) : null}
        {notice !== null ? <Text selectable style={styles.warn}>{notice}</Text> : null}
        <View style={styles.submit}>
          <PrimaryButton
            kind={workspace?.type ?? "personal"}
            label="确认入账"
            onPress={() => {
              if ((kind === "expense" || kind === "income") && resolvedOther.length === 0) {
                setNotice("还没有内部收支分类，这笔没有入账。");
                return;
              }
              const note = description.trim().length > 0 ? description : chip;
              const posted = props.controller.postEntryForm({
                kind,
                description: note,
                txDate,
                amountText,
                paymentAccountId,
                otherAccountId: resolvedOther,
                ...(settledText.trim().length > 0 ? { settledText } : {}),
              });
              if (!posted.posted) {
                setNotice(`${posted.message} ${posted.requestId}`);
                return;
              }
              props.onPosted();
            }}
          />
        </View>
      </ScrollView>
    </KeyboardSafeView>
  );
}

function AccountRow(props: {
  readonly item: AccountChoice;
  readonly selected: boolean;
  readonly tint: string;
  readonly onPress: () => void;
}) {
  const theme = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      style={[styles.account, props.selected ? { borderColor: props.tint, backgroundColor: props.tint } : { backgroundColor: theme.card, borderColor: theme.border }]}
    >
      <BankBadge bankPresetCode={props.item.bankPresetCode} />
      <View style={styles.accountText}>
        <Text style={[styles.accountName, { color: props.selected ? theme.onPrimary : theme.ink }]}>{props.item.name}</Text>
        <Text style={[styles.muted, { color: props.selected ? theme.onPrimary : theme.inkMuted }]}>{props.item.currency}</Text>
      </View>
      {props.selected ? <Check color={theme.onPrimary} size={18} strokeWidth={ICON_STROKE} /> : null}
    </Pressable>
  );
}

function todayText(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { gap: 10, padding: 16, paddingBottom: 28 },
  title: { color: color.ink, fontSize: 28, fontWeight: typeRole.emphasis },
  label: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
  warn: { color: color.danger },
  segment: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 4, padding: 4 },
  segmentItem: { borderRadius: radius.thumb, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  segmentText: { color: color.ink, fontWeight: typeRole.emphasis },
  templates: { gap: 8 },
  template: { backgroundColor: color.surface, borderRadius: radius.pill, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 14 },
  amountCard: { alignItems: "center", backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  currency: { fontFamily: OPEN_FONT.interBold, fontSize: 18, fontVariant: tabularNums, fontWeight: typeRole.emphasis },
  amount: { color: color.ink, flex: 1, fontFamily: OPEN_FONT.interBold, fontSize: 32, fontVariant: tabularNums, fontWeight: typeRole.emphasis, minHeight: 48 },
  stack: { gap: 8 },
  account: { alignItems: "center", backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12, paddingVertical: 8 },
  accountText: { flex: 1 },
  accountName: { color: color.ink, fontWeight: typeRole.emphasis },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  submit: { marginTop: 8 },
});
