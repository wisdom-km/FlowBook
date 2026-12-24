import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { ScreenFailure } from "../model/core5Models";
import type { BillImportView } from "../model/utilityModels";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";

interface BillImportPreviewScreenProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onImported: () => void;
}

export function BillImportPreviewScreen(props: BillImportPreviewScreenProps) {
  const theme = useAppTheme();
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const accounts = props.controller.accountChoices().filter((item) => item.includeInNetWorth && item.groupKind === "liquid");
  const [csvText, setCsvText] = useState("");
  const [funding, setFunding] = useState(accounts[0]?.id ?? "");
  const [preview, setPreview] = useState<BillImportView | null>(null);
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (commit: boolean) => {
    setBusy(true);
    const input = { csvText, fundingAccountId: funding };
    const result = commit ? props.controller.commitImport(input) : props.controller.previewImport(input);
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setFailure(null);
    setPreview(result);
    if (commit) {
      props.onImported();
    }
  };
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={[styles.title, { color: theme.ink }]}>账单导入预览</Text>
      <Text style={{ color: theme.inkMuted }}>粘贴微信或支付宝 CSV，或从手机里选择 CSV / XLSX 文件。</Text>
      <SecondaryButton kind={kind} label="选择本地 CSV / XLSX 文件" onPress={() => {
        void props.controller.pickBillFile().then((picked) => {
          if (!picked.ok) {
            setFailure(picked);
            return;
          }
          setFailure(null);
          if (picked.csvText !== null) {
            setCsvText(picked.csvText);
          }
          if (picked.xlsxBytes !== null) {
            setBusy(true);
            const result = props.controller.previewImport({ csvText, fundingAccountId: funding, xlsxBytes: picked.xlsxBytes });
            setBusy(false);
            if (!result.ok) {
              setFailure(result);
              return;
            }
            setPreview(result);
          }
        });
      }} />
      {busy ? <ScreenNotice title="正在解析账单" /> : null}
      {failure !== null ? <ScreenNotice title="账单没有导入" detail={failure.message} requestId={failure.requestId} /> : null}
      <TextInput
        multiline
        value={csvText}
        onChangeText={setCsvText}
        placeholder="在这里粘贴 CSV 文本"
        placeholderTextColor={theme.inkSubtle}
        style={[styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }]}
      />
      <Text style={[styles.section, { color: theme.ink }]}>资金账户</Text>
      {accounts.length === 0 ? <ScreenNotice title="还没有资金账户" detail="先到资产页开一个计入净资产的流动账户。" /> : null}
      {accounts.map((item) => {
        const on = funding === item.id;
        return (
          <Pressable key={item.id} accessibilityRole="button" onPress={() => setFunding(item.id)} style={[styles.choice, { backgroundColor: on ? theme.primary : theme.card, borderColor: on ? theme.primary : theme.border }]}>
            <Text style={[styles.name, { color: on ? theme.onPrimary : theme.ink }]}>{item.name}</Text>
          </Pressable>
        );
      })}
      <SecondaryButton kind={kind} label="预览解析" onPress={() => run(false)} />
      {preview !== null ? (
        <View style={[styles.stats, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.name, { color: theme.ink }]}>{`新增 ${preview.added}`}</Text>
          <Text style={[styles.name, { color: theme.ink }]}>{`内部转账 ${preview.transfer}`}</Text>
          <Text style={[styles.name, { color: theme.ink }]}>{`跳过 ${preview.skipped}`}</Text>
        </View>
      ) : null}
      {preview !== null && preview.rows.length === 0 ? <ScreenNotice title="没有解析出账单行" detail="请检查表头是不是微信或支付宝导出。" /> : null}
      {preview?.rows.map((row, index) => (
        <View key={`${row.title}-${index}`} style={styles.row}>
          <Text style={[styles.name, { color: theme.ink }]}>{row.title}</Text>
          <SemanticBadge tone={row.badge === "跳过" ? "warning" : row.kind === "transfer" ? "info" : "success"} label={row.badge} />
        </View>
      ))}
      <PrimaryButton kind={kind} label="生成快照并确认导入" onPress={() => run(true)} />
      {preview?.snapshotPath !== null && preview?.snapshotPath !== undefined ? <Text style={{ color: theme.inkMuted }}>导入前安全快照已落盘。</Text> : null}
    </ScrollView>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 8, padding: 12 },
  title: { fontSize: 22, fontWeight: typeRole.emphasis },
  section: { fontWeight: typeRole.emphasis },
  name: { fontWeight: typeRole.emphasis },
  choice: { borderRadius: radius.card, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  input: { borderRadius: radius.thumb, borderWidth: 1, minHeight: 120, padding: 12, textAlignVertical: "top" },
  stats: { borderRadius: radius.card, borderWidth: 1, padding: 12 },
  row: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
});
