import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import type { PdfPlanView } from "../model/utilityModels";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

interface AiBatchConfirmSheetProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onPosted: () => void;
}

export function AiBatchConfirmSheet(props: AiBatchConfirmSheetProps) {
  const theme = useAppTheme();
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const drafts = props.controller.pendingDrafts();
  const accounts = props.controller.accountChoices().filter((item) => item.groupKind === "liquid" && item.includeInNetWorth);
  const [picked, setPicked] = useState<readonly string[]>(drafts.map((item) => item.id));
  const [pay, setPay] = useState(accounts[0]?.id ?? "");
  const [totalText, setTotalText] = useState("");
  const [relPath, setRelPath] = useState("");
  const [pages, setPages] = useState<readonly number[]>([]);
  const [plan, setPlan] = useState<PdfPlanView | null>(null);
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
      {failure !== null ? <ScreenNotice title="这次没有完成" detail={failure.message} requestId={failure.requestId} /> : null}
      {drafts.length === 0 ? <ScreenNotice title="还没有待确认草稿" detail="确认卡入账后会离开这个队列。" /> : null}
      <Pressable accessibilityRole="button" onPress={() => setPicked(picked.length === drafts.length ? [] : drafts.map((item) => item.id))} style={styles.hit}>
        <Text style={[styles.name, { color: theme.ink }]}>{picked.length === drafts.length ? "取消全选" : "全选"}</Text>
      </Pressable>
      {cross.length > 0 ? (
        <View style={styles.warn}>
          <Text style={styles.warnText}>有草稿像是另一类账本。转交只移动待确认队列，不会切换当前账本。</Text>
        </View>
      ) : null}
      {drafts.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => toggle(item.id)} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.name, { color: theme.ink }]}>{`${picked.includes(item.id) ? "已选" : "未选"} · ${item.title}`}</Text>
          <Text style={{ color: theme.inkMuted }}>{item.crossBook ? "疑似另一类账本" : "当前账本"}</Text>
          {item.crossBook ? (
            <SecondaryButton
              kind={kind}
              label="转交另一账本"
              onPress={() => {
                const moved = props.controller.transferCardToWorkspace(item.id, item.workspaceType === "company" ? "company" : "personal");
                show(moved);
                if (moved.ok) {
                  setPicked((value) => value.filter((id) => id !== item.id));
                }
              }}
            />
          ) : null}
        </Pressable>
      ))}
      <Text style={[styles.section, { color: theme.ink }]}>默认支付账户</Text>
      {accounts.length === 0 ? <Text style={{ color: theme.inkMuted }}>还没有可支付的账户。</Text> : null}
      {accounts.map((item) => {
        const on = pay === item.id;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            onPress={() => setPay(item.id)}
            style={[styles.choice, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}
          >
            <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item.name}</Text>
          </Pressable>
        );
      })}
      <PrimaryButton
        kind={kind}
        label="批量确认入账"
        onPress={() => {
          const saved = props.controller.confirmBatchCards(picked, pay.length > 0 ? { paymentAccountId: pay } : undefined);
          if (!saved.posted) {
            setFailure({ ok: false, requestId: saved.requestId, message: saved.message });
            return;
          }
          props.onPosted();
        }}
      />
      <Text style={[styles.section, { color: theme.ink }]}>PDF 超过 5 页</Text>
      <TextInput value={totalText} onChangeText={setTotalText} placeholder="总页数" placeholderTextColor={theme.inkSubtle} keyboardType="number-pad" style={[styles.input, { backgroundColor: theme.card, borderColor: theme.border, color: theme.ink }]} />
      <TextInput value={relPath} onChangeText={setRelPath} placeholder="原 PDF 相对路径" placeholderTextColor={theme.inkSubtle} style={[styles.input, { backgroundColor: theme.card, borderColor: theme.border, color: theme.ink }]} />
      <SecondaryButton
        kind={kind}
        label="生成选页建议"
        onPress={() => {
          const total = Number(totalText);
          const next = props.controller.planPdfPages(total, pages.length === 0 ? undefined : pages, relPath);
          if (!next.ok) {
            setFailure(next);
            setPlan(null);
            return;
          }
          setPlan(next);
          setPages(next.needsUserSelection ? next.suggestedPages : next.selectedPages);
        }}
      />
      {plan !== null ? <Text style={{ color: theme.inkMuted }}>{plan.message}</Text> : null}
      <View style={styles.grid}>
        {(plan === null ? [] : Array.from({ length: plan.totalPages }, (_, index) => index + 1)).map((page) => {
          const on = pages.includes(page);
          return (
            <Pressable
              key={page}
              accessibilityRole="button"
              onPress={() => setPages((value) => (value.includes(page) ? value.filter((item) => item !== page) : [...value, page]))}
              style={[styles.page, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}
            >
              <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{page}</Text>
            </Pressable>
          );
        })}
      </View>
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
  input: { borderRadius: radius.card, borderWidth: 1, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  page: { alignItems: "center", borderRadius: radius.card, borderWidth: 1, height: MIN_TOUCH_TARGET, justifyContent: "center", width: MIN_TOUCH_TARGET },
});
