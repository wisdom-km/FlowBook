import { useState } from "react";
import { Modal, ScrollView, Text, TextInput } from "react-native";
import type { AppController } from "../../composition/appController";
import type { EntryDetailModel } from "../model/dailyModels";
import { useAppTheme } from "../tokens/ThemeContext";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { FlowBottomSheet } from "./FlowBottomSheet";
import { PrimaryButton, SecondaryButton } from "./FlowButtons";

export function AssistantAmountCorrection({ entry, controller, disabled, onSaved }: {
  readonly entry: EntryDetailModel;
  readonly controller: AppController;
  readonly disabled: boolean;
  readonly onSaved: (entryId: string) => void;
}) {
  const theme = useAppTheme();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string>();
  return <>
    <SecondaryButton kind="personal" label="更正记账金额" disabled={disabled} onPress={() => {
      setAmount((entry.amountMinor / 100).toFixed(2));
      setError(undefined);
      setOpen(true);
    }} />
    <Modal visible={open && !disabled} transparent onRequestClose={() => setOpen(false)}>
      <FlowBottomSheet visible={open && !disabled} onClose={() => setOpen(false)}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            <Text accessibilityRole="header" style={{ color: theme.ink, fontSize: 18, fontWeight: "700" }}>更正记账金额</Text>
            <Text style={{ color: theme.ink }}>原金额 {formatDisplayMoney(entry.amountMinor, "CNY", false)}</Text>
            <Text style={{ color: theme.inkMuted }}>确认后冲销原分录并按新金额重记，原记录保留。</Text>
            <TextInput accessibilityLabel="更正后的人民币金额" keyboardType="decimal-pad" value={amount} onChangeText={setAmount}
              style={{ color: theme.ink, borderColor: theme.border, borderWidth: 1, minHeight: 44, borderRadius: 8, padding: 8 }} />
            {error ? <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>{error}</Text> : null}
            <PrimaryButton kind="personal" label="确认更正" onPress={() => {
              const result = controller.correctAssistantAmount({ entryId: entry.entryId, amountText: amount,
                originalAmountMinor: entry.amountMinor, description: entry.description, categoryId: entry.categoryId });
              if (!result.posted || !result.entryId) { setError(result.message); return; }
              setOpen(false);
              onSaved(result.entryId);
            }} />
            <SecondaryButton kind="personal" label="保留原金额" onPress={() => setOpen(false)} />
        </ScrollView>
      </FlowBottomSheet>
    </Modal>
  </>;
}
