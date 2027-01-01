import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { tabularNums, MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

interface AiBatchConfirmSheetProps {
  readonly controller: AppController;
  readonly onOpenCard: (id: string) => void;
  readonly onClose: () => void;
  readonly onPosted: () => void;
}

export function AiBatchConfirmSheet(props: AiBatchConfirmSheetProps) {
  const theme = useAppTheme();
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const target = props.controller.otherWorkspaces().find((book) => book.type !== kind);
  const drafts = props.controller.pendingDrafts();
  const accounts = props.controller.accountChoices().filter((item) => item.groupKind === "liquid" && item.includeInNetWorth);
  const [picked, setPicked] = useState<readonly string[]>(drafts.map((item) => item.id));
  const [pay, setPay] = useState("");
  const [committed, setCommitted] = useState(0);
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const cross = drafts.filter((item) => item.crossBook);
  const toggle = (id: string) => setPicked((value) => (value.includes(id) ? value.filter((item) => item !== id) : [...value, id]));
  const show = (result: ScreenFailure | { ok: true }) => {
    if (!result.ok) {
      setFailure(result);
    }
  };
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={[styles.title, { color: theme.ink }]}>AI 批量确认</Text>
      {failure !== null ? <ScreenNotice title={committed > 0 ? `已记 ${committed} 笔，剩 ${picked.length} 笔` : "这次没有完成"} detail={failure.message} requestId={failure.requestId} /> : null}
      {drafts.length === 0 ? <ScreenNotice title="还没有待确认草稿" detail="确认卡入账后会离开这个队列。" /> : null}
      <Pressable accessibilityRole="button" onPress={() => setPicked(picked.length === drafts.length ? [] : drafts.map((item) => item.id))} style={styles.hit}>
        <Text style={[styles.name, { color: theme.ink }]}>{picked.length === drafts.length ? "取消全选" : "全选"}</Text>
      </Pressable>
      {cross.length > 0 ? (
        <View style={styles.warn}>
          <Text style={styles.warnText}>有草稿像是另一类账本。转交只移动待确认队列，不会切换当前账本。</Text>
        </View>
      ) : null}
      {drafts.map((item) => {
        const draft = props.controller.suggestion(item.id);
        const direction = draft?.direction === "income" ? "收入" : "支出";
        const accountId = draft?.paymentAccountId || pay;
        const accountLabel = accounts.find(account => account.id === accountId)?.name;
        return (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => toggle(item.id)} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.name, { color: theme.ink }]}>{`${picked.includes(item.id) ? "已选" : "未选"} · ${item.title}`}</Text>
          <Text style={{ color: theme.inkMuted }}>{item.crossBook ? "疑似另一类账本" : "当前账本"}</Text>
          {draft && <Text style={{ color: theme.ink, fontVariant: tabularNums }}>
            {direction} · {draft.txDate} · {accountLabel ?? "账户待选"}
          </Text>}
          {draft?.currency && <Text style={{ color: theme.ink, fontVariant: tabularNums }}>
            {formatDisplayMoney(item.amountMinor, draft.currency, props.controller.privacyHidden(), draft.direction === "income" ? "income" : "expense")}
            {draft.pdfSource ? ` · PDF 第 ${draft.pdfSource.page} 页（未归档）` : ""}
          </Text>}
          <SecondaryButton kind={kind} label="核对单笔" onPress={() => props.onOpenCard(item.id)} />
          {target && (item.crossBook || draft?.currency) ? (
            <SecondaryButton
              kind={kind}
              label={target.type === "company" ? "转交公司账本" : "转交个人账本"}
              onPress={() => {
                const moved = props.controller.transferCardToWorkspace(item.id, target.type);
                show(moved);
                if (moved.ok) {
                  setPicked((value) => value.filter((id) => id !== item.id));
                }
              }}
            />
          ) : null}
        </Pressable>
      ); })}
      <Text style={[styles.section, { color: theme.ink }]}>批量账户 · 仅补齐未指定账户</Text>
      <Text style={{ color: theme.inkMuted }}>已有账户会保留，如需修改可核对单笔。收支方向与日期见各行。</Text>
      {accounts.length === 0 ? <Text style={{ color: theme.inkMuted }}>还没有可支付的账户。</Text> : null}
      {accounts.map((item) => {
        const on = pay === item.id;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => setPay(on ? "" : item.id)}
            style={[styles.choice, { backgroundColor: theme.card, borderColor: on ? theme.primary : theme.border }]}
          >
            <Text style={[styles.name, { color: theme.ink }]}>{on ? "✓ " : ""}{item.name}</Text>
          </Pressable>
        );
      })}
      <PrimaryButton
        kind={kind}
        label={committed > 0 ? `处理剩余 ${picked.length} 笔` : "批量确认入账"}
        disabled={picked.length === 0}
        onPress={() => {
          const saved = props.controller.confirmBatchCards(picked, pay.length > 0 ? { fillMissingPaymentOnly: true, paymentAccountId: pay } : undefined);
          if (!saved.posted) {
            setCommitted(value => value + (saved.batchProgress?.succeeded ?? 0));
            const pending = new Set(props.controller.pendingDrafts().map((item) => item.id));
            setPicked(picked.filter((id) => pending.has(id)));
            setFailure({ ok: false, requestId: saved.requestId, message: saved.message });
            return;
          }
          props.onPosted();
        }}
      />
    </ScrollView>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 8, padding: 12 },
  title: { fontSize: 22, fontWeight: typeRole.emphasis },
  section: { fontWeight: typeRole.emphasis, marginTop: 8 },
  name: { fontWeight: typeRole.emphasis },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  choice: { borderRadius: radius.card, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  card: { borderRadius: radius.card, borderWidth: 1, gap: 4, padding: 12 },
  warn: { backgroundColor: color.warningWash, borderRadius: radius.card, padding: 12 },
  warnText: { color: color.warning, fontWeight: typeRole.emphasis },
});
