import { useState } from "react";
import { StyleSheet, Text, TextInput } from "react-native";
import type { AppController } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton } from "../components/FlowButtons";
import { color, radius, typeRole } from "../tokens/tokens";

function toMinor(raw: string, jpy: boolean): number | null {
  const text = raw.trim();
  const match = jpy ? /^(\d{1,9})$/.exec(text) : /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match?.[1]) {
    return null;
  }
  const whole = Number(match[1]);
  const frac = Number((match[2] ?? "").padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) {
    return null;
  }
  const minor = jpy ? whole : whole * 100 + frac;
  return minor > 0 ? minor : null;
}

interface ManualEntrySheetProps {
  readonly controller: AppController;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onPosted: () => void;
}

export function ManualEntrySheet(props: ManualEntrySheetProps) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const workspace = props.controller.currentWorkspace();
  const jpy = workspace?.baseCurrency === "JPY";
  return (
    <FlowBottomSheet visible={props.visible} onClose={props.onClose}>
      <Text style={styles.title}>手动记一笔</Text>
      <Text style={styles.hint}>完整表单将在 Phase 4B 接入。这里先记一笔支出。</Text>
      <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={jpy ? "金额（日元）" : "金额（元）"} placeholderTextColor={color.inkSubtle} style={styles.input} />
      <TextInput value={note} onChangeText={setNote} placeholder="备注" placeholderTextColor={color.inkSubtle} style={styles.input} />
      {message !== null ? <Text selectable style={styles.warn}>{message}</Text> : null}
      <PrimaryButton
        kind={workspace?.type ?? "personal"}
        label="确认入账"
        onPress={() => {
          const minor = toMinor(amount, jpy);
          const today = new Date().toISOString().slice(0, 10);
          if (minor === null || note.trim().length === 0) {
            setMessage("请填写大于 0 的金额和备注。");
            return;
          }
          const posted = props.controller.postManual({ amountMinor: minor, description: note.trim(), txDate: today });
          if (!posted.posted) {
            setMessage(`${posted.message} ${posted.requestId}`);
            return;
          }
          setAmount("");
          setNote("");
          setMessage(null);
          props.onPosted();
        }}
      />
    </FlowBottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { color: color.ink, fontSize: 18, fontWeight: typeRole.emphasis },
  hint: { color: color.inkMuted, marginVertical: 8 },
  input: { borderColor: color.border, borderRadius: radius.thumb, borderWidth: 1, color: color.ink, marginBottom: 8, minHeight: 44, paddingHorizontal: 10 },
  warn: { color: color.danger, marginBottom: 8 },
});
