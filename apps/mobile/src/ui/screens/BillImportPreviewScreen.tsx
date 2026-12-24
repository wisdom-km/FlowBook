import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { ScreenNotice } from "../components/ScreenNotice";
import { SemanticBadge } from "../components/SemanticBadge";
import type { ScreenFailure } from "../model/core5Models";
import type { BillImportView } from "../model/utilityModels";
import { MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme } from "../tokens/tokens";

interface BillImportPreviewScreenProps {
  readonly controller: AppController;
  readonly onClose: () => void;
  readonly onImported: () => void;
}

export function BillImportPreviewScreen(props: BillImportPreviewScreenProps) {
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const theme = workspaceTheme(kind);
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.top}>
        <Text style={styles.title}>账单导入预览</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={props.onClose} style={styles.hit}>
          <Text style={{ color: theme.primary }}>返回</Text>
        </Pressable>
      </View>
      <Text style={styles.muted}>粘贴微信或支付宝 CSV，或从手机里选择 CSV / XLSX 文件。</Text>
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
        placeholderTextColor={color.inkSubtle}
        style={styles.input}
      />
      <Text style={styles.section}>资金账户</Text>
      {accounts.length === 0 ? <ScreenNotice title="还没有资金账户" detail="先到资产页开一个计入净资产的流动账户。" /> : null}
      {accounts.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => setFunding(item.id)} style={styles.hit}>
          <Text style={{ color: funding === item.id ? theme.primary : color.ink }}>{item.name}</Text>
        </Pressable>
      ))}
      <SecondaryButton kind={kind} label="预览解析" onPress={() => run(false)} />
      {preview !== null ? (
        <View style={styles.stats}>
          <Text style={styles.name}>{`新增 ${preview.added}`}</Text>
          <Text style={styles.name}>{`内部转账 ${preview.transfer}`}</Text>
          <Text style={styles.name}>{`跳过 ${preview.skipped}`}</Text>
        </View>
      ) : null}
      {preview !== null && preview.rows.length === 0 ? <ScreenNotice title="没有解析出账单行" detail="请检查表头是不是微信或支付宝导出。" /> : null}
      {preview?.rows.map((row, index) => (
        <View key={`${row.title}-${index}`} style={styles.row}>
          <Text style={styles.name}>{row.title}</Text>
          <SemanticBadge tone={row.badge === "跳过" ? "warning" : row.kind === "transfer" ? "info" : "success"} label={row.badge} />
        </View>
      ))}
      <PrimaryButton kind={kind} label="生成快照并确认导入" onPress={() => run(true)} />
      {preview?.snapshotPath !== null && preview?.snapshotPath !== undefined ? <Text style={styles.muted}>导入前安全快照已落盘。</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  content: { gap: 8, padding: 16 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  title: { color: color.ink, fontSize: 22, fontWeight: typeRole.emphasis },
  section: { color: color.ink, fontWeight: typeRole.emphasis },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  muted: { color: color.inkMuted },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  input: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, color: color.ink, minHeight: 120, padding: 12, textAlignVertical: "top" },
  stats: { backgroundColor: color.surface, borderColor: color.border, borderRadius: radius.card, borderWidth: 1, padding: 12 },
  row: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: MIN_TOUCH_TARGET },
});
