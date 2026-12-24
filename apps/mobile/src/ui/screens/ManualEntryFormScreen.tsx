import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton } from "../components/FlowButtons";
import { ScreenNotice } from "../components/ScreenNotice";
import type { EntryKindName } from "../model/dailyModels";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme } from "../tokens/tokens";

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
  const kindTheme = workspace?.type ?? "personal";
  const theme = workspaceTheme(kindTheme);
  const choices = props.controller.accountChoices();
  const [kind, setKind] = useState<EntryKindName>("expense");
  const [description, setDescription] = useState("");
  const [amountText, setAmountText] = useState("");
  const [settledText, setSettledText] = useState("");
  const [txDate, setTxDate] = useState(todayText());
  const [paymentAccountId, setPaymentAccountId] = useState(preferredPayment(choices));
  const [otherAccountId, setOtherAccountId] = useState(preferredOther(choices, preferredPayment(choices)));
  const [rateText, setRateText] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const payment = choices.find((item) => item.id === paymentAccountId);
  const other = choices.find((item) => item.id === otherAccountId);
  const cross = payment !== undefined && other !== undefined && payment.currency !== other.currency;
  useEffect(() => {
    if (!cross || amountText.trim().length === 0 || settledText.trim().length === 0) {
      setRateText(null);
      return;
    }
    const preview = props.controller.previewRate({ kind, amountText, settledText, paymentAccountId, otherAccountId });
    setRateText(preview.ok ? preview.rateLabel : null);
    if (!preview.ok) {
      setNotice(`${preview.message} ${preview.requestId}`);
    }
  }, [props.controller, cross, kind, amountText, settledText, paymentAccountId, otherAccountId]);
  if (workspace === null) {
    return <ScreenNotice title="还没有账本" detail="先建立个人或公司账本。" />;
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable accessibilityRole="button" onPress={props.onClose} style={styles.hit}>
        <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>关闭</Text>
      </Pressable>
      <Text style={styles.title}>手动记一笔</Text>
      <Text style={styles.muted}>语音输入请使用系统输入法。离线也可以记账。</Text>
      <View style={styles.pills}>
        {KINDS.map((item) => (
          <Pressable key={item.id} accessibilityRole="button" onPress={() => setKind(item.id)} style={[styles.pill, kind === item.id ? { backgroundColor: theme.wash } : null]}>
            <Text style={styles.pillText}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
        {TEMPLATES.map((item) => (
          <Pressable
            key={item.label}
            accessibilityRole="button"
            onPress={() => {
              setKind(item.kind);
              setDescription(item.description);
            }}
            style={styles.pill}
          >
            <Text style={styles.pillText}>{item.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {choices.length === 0 ? <ScreenNotice title="还没有账户" detail="先在资产里准备收付账户。" /> : null}
      <Text style={styles.label}>收付账户</Text>
      <AccountPicks choices={choices} selected={paymentAccountId} onSelect={setPaymentAccountId} />
      <Text style={styles.label}>{kind === "transfer" ? "转入账户" : kind === "lending" || kind === "borrowing" ? "本金账户" : "分类账户"}</Text>
      <AccountPicks choices={choices} selected={otherAccountId} onSelect={setOtherAccountId} />
      <Text style={styles.label}>日期</Text>
      <TextInput value={txDate} onChangeText={setTxDate} placeholder="YYYY-MM-DD" placeholderTextColor={color.inkSubtle} style={styles.input} />
      <Text style={styles.label}>描述</Text>
      <TextInput value={description} onChangeText={setDescription} placeholder="这笔是什么" placeholderTextColor={color.inkSubtle} style={styles.input} />
      <Text style={styles.label}>{kind === "transfer" ? "实到金额" : "金额"}</Text>
      <TextInput value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="整数或两位小数，日元不带小数" placeholderTextColor={color.inkSubtle} style={styles.input} />
      {cross ? (
        <>
          <Text style={styles.label}>{kind === "transfer" ? "实际转出" : "实际扣款"}</Text>
          <TextInput value={settledText} onChangeText={setSettledText} keyboardType="decimal-pad" placeholder="实扣或实到金额" placeholderTextColor={color.inkSubtle} style={styles.input} />
          <Text style={styles.muted}>{rateText === null ? "填写两边金额后显示锁定汇率" : `锁定汇率 ${rateText}`}</Text>
        </>
      ) : null}
      {notice !== null ? <Text selectable style={styles.warn}>{notice}</Text> : null}
      <PrimaryButton
        kind={kindTheme}
        label="确认入账"
        onPress={() => {
          const posted = props.controller.postEntryForm({
            kind,
            description,
            txDate,
            amountText,
            paymentAccountId,
            otherAccountId,
            ...(settledText.trim().length > 0 ? { settledText } : {}),
          });
          if (!posted.posted) {
            setNotice(`${posted.message} ${posted.requestId}`);
            return;
          }
          props.onPosted();
        }}
      />
    </ScrollView>
  );
}

function todayText(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function preferredPayment(choices: ReturnType<AppController["accountChoices"]>): string {
  return choices.find((item) => item.groupKind === "liquid" && item.includeInNetWorth)?.id ?? choices[0]?.id ?? "";
}

function preferredOther(choices: ReturnType<AppController["accountChoices"]>, paymentId: string): string {
  return choices.find((item) => !item.includeInNetWorth && item.id !== paymentId)?.id
    ?? choices.find((item) => item.id !== paymentId)?.id
    ?? "";
}

function AccountPicks(props: {
  readonly choices: ReturnType<AppController["accountChoices"]>;
  readonly selected: string;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <View style={styles.pills}>
      {props.choices.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => props.onSelect(item.id)} style={[styles.pill, props.selected === item.id ? styles.selected : null]}>
          <Text style={styles.pillText}>{`${item.name} ${item.currency}`}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { padding: 16, gap: 8 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  title: { color: color.ink, fontSize: 22, fontWeight: typeRole.emphasis },
  label: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
  warn: { color: color.danger },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { borderRadius: radius.pill, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  selected: { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1 },
  pillText: { color: color.ink, fontWeight: typeRole.emphasis },
  input: { borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, color: color.ink, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 10 },
});
