import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import type { PdfPlanView } from "../model/utilityModels";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme } from "../tokens/tokens";

interface AiBatchConfirmSheetProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onPosted: () => void;
}

export function AiBatchConfirmSheet(props: AiBatchConfirmSheetProps) {
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const theme = workspaceTheme(kind);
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.top}>
        <Text style={styles.title}>AI 批量确认</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="关闭" onPress={props.onClose} style={styles.hit}>
          <Text style={{ color: theme.primary }}>关闭</Text>
        </Pressable>
      </View>
      {failure !== null ? <ScreenNotice title="这次没有完成" detail={failure.message} requestId={failure.requestId} /> : null}
      {drafts.length === 0 ? <ScreenNotice title="还没有待确认草稿" detail="确认卡入账后会离开这个队列。" /> : null}
      <Pressable accessibilityRole="button" onPress={() => setPicked(picked.length === drafts.length ? [] : drafts.map((item) => item.id))} style={styles.hit}>
        <Text style={styles.name}>{picked.length === drafts.length ? "取消全选" : "全选"}</Text>
      </Pressable>
      {cross.length > 0 ? (
        <View style={styles.warn}>
          <Text style={styles.warnText}>有草稿像是另一类账本。转交只移动待确认队列，不会切换当前账本。</Text>
        </View>
      ) : null}
      {drafts.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => toggle(item.id)} style={styles.card}>
          <Text style={styles.name}>{`${picked.includes(item.id) ? "已选" : "未选"} · ${item.title}`}</Text>
          <Text style={styles.muted}>{item.crossBook ? "疑似另一类账本" : "当前账本"}</Text>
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
      <Text style={styles.section}>默认支付账户</Text>
      {accounts.length === 0 ? <Text style={styles.muted}>还没有可支付的账户。</Text> : null}
      {accounts.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => setPay(item.id)} style={styles.hit}>
          <Text style={{ color: pay === item.id ? theme.primary : color.ink }}>{item.name}</Text>
        </Pressable>
      ))}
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
      <Text style={styles.section}>PDF 超过 5 页</Text>
      <TextInput value={totalText} onChangeText={setTotalText} placeholder="总页数" placeholderTextColor={color.inkSubtle} keyboardType="number-pad" style={styles.input} />
      <TextInput value={relPath} onChangeText={setRelPath} placeholder="原 PDF 相对路径" placeholderTextColor={color.inkSubtle} style={styles.input} />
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
      {plan !== null ? <Text style={styles.muted}>{plan.message}</Text> : null}
      <View style={styles.grid}>
        {(plan === null ? [] : Array.from({ length: plan.totalPages }, (_, index) => index + 1)).map((page) => (
          <Pressable
            key={page}
            accessibilityRole="button"
            onPress={() => setPages((value) => (value.includes(page) ? value.filter((item) => item !== page) : [...value, page]))}
            style={[styles.page, pages.includes(page) ? { backgroundColor: theme.wash } : null]}
          >
            <Text style={styles.name}>{page}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { gap: 8, padding: 16 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  title: { color: color.ink, fontSize: 22, fontWeight: typeRole.emphasis },
  section: { color: color.ink, fontWeight: typeRole.emphasis, marginTop: 8 },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  card: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, gap: 4, padding: 12 },
  warn: { backgroundColor: color.warningWash, borderRadius: radius.card, padding: 12 },
  warnText: { color: color.warning, fontWeight: typeRole.emphasis },
  input: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, color: color.ink, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  page: { alignItems: "center", backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, height: MIN_TOUCH_TARGET, justifyContent: "center", width: MIN_TOUCH_TARGET },
});
