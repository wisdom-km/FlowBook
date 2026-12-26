import { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController, InvoiceConfirmInput } from "../../composition/appController";
import { FlowSwitch } from "../components/FlowSwitch";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { SemanticBadge } from "../components/SemanticBadge";
import { useAppTheme } from "../tokens/ThemeContext";
import { color, radius, typeRole } from "../tokens/tokens";

interface AiConfirmInvoiceScreenProps {
  readonly controller: AppController;
  readonly cardId: string | null;
  readonly onClose: () => void;
  readonly onPosted: () => void;
}

function blank(today: string): InvoiceConfirmInput {
  return {
    description: "",
    txDate: today,
    paymentAccountId: "",
    categoryAccountId: "",
    amountMinor: 0,
    netMinor: 0,
    taxMinor: 0,
    grossMinor: 0,
    linkPersonalAdvance: false,
  };
}

function parseMinor(raw: string): number {
  const match = /^(\d{1,9})$/.exec(raw.trim());
  if (!match?.[1]) {
    return 0;
  }
  const value = Number(match[1]);
  return Number.isSafeInteger(value) ? value : 0;
}

function parseYuanToMinor(raw: string): number {
  const match = /^(\d{1,9})(?:\.(\d{0,2}))?$/.exec(raw.trim());
  if (match?.[1] === undefined) {
    return 0;
  }
  const frac = (match[2] ?? "").padEnd(2, "0");
  const combined = `${match[1]}${frac}`.replace(/^0+(?=\d)/, "");
  const value = Number(combined);
  return Number.isSafeInteger(value) ? value : 0;
}

function minorToYuan(minor: number): string {
  const safe = Number.isSafeInteger(minor) && minor > 0 ? minor : 0;
  const digits = String(safe).padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function AiConfirmInvoiceScreen(props: AiConfirmInvoiceScreenProps) {
  const theme = useAppTheme();
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  const today = new Date().toISOString().slice(0, 10);
  const saved = props.cardId === null ? null : props.controller.suggestion(props.cardId);
  const choices = props.controller.accountChoices();
  const payment = choices.find((item) => item.includeInNetWorth && item.groupKind === "liquid")?.id ?? "";
  const category = choices.find((item) => !item.includeInNetWorth)?.id ?? "";
  const seeded = saved ?? blank(today);
  const [draft, setDraft] = useState<InvoiceConfirmInput>(seeded);
  const [yuanText, setYuanText] = useState(minorToYuan(seeded.amountMinor));
  const [dateText, setDateText] = useState(seeded.txDate);
  const [zoomed, setZoomed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const accountsReady = {
    paymentAccountId: draft.paymentAccountId.length > 0 ? draft.paymentAccountId : payment,
    categoryAccountId: draft.categoryAccountId.length > 0 ? draft.categoryAccountId : category,
  };
  const yuanMinor = parseYuanToMinor(yuanText);
  const ready: InvoiceConfirmInput = kind === "personal"
    ? { ...draft, ...accountsReady, txDate: dateText, amountMinor: yuanMinor, netMinor: yuanMinor, taxMinor: 0, grossMinor: yuanMinor }
    : { ...draft, ...accountsReady };
  const preview = props.controller.previewInvoice(ready);
  const field = [styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }];
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={[styles.title, { color: theme.ink }]}>确认入账</Text>
      <View style={[styles.preview, { backgroundColor: theme.card, borderColor: theme.border }, zoomed ? styles.previewLarge : null]}>
        {ready.imageUri ? (
          <Image source={{ uri: ready.imageUri }} resizeMode="contain" style={[styles.photo, zoomed ? styles.photoLarge : null]} />
        ) : (
          <Text style={{ color: theme.inkMuted }}>票据原图不进入对话。放大只扩大这块预览。</Text>
        )}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={zoomed ? "收起预览" : "点击放大"} onPress={() => setZoomed((value) => !value)} style={styles.zoom}>
        <Text style={styles.zoomText}>{zoomed ? "收起预览" : "点击放大"}</Text>
      </Pressable>
      <SemanticBadge tone={preview.match ? "success" : "danger"} label={preview.message} dot />
      <TextInput value={ready.description} onChangeText={(description) => setDraft({ ...ready, description })} placeholder="摘要" placeholderTextColor={theme.inkSubtle} style={field} />
      {kind === "personal" ? (
        <>
          <TextInput value={yuanText} onChangeText={setYuanText} placeholder="金额（元，例如 38.50）" placeholderTextColor={theme.inkSubtle} keyboardType="decimal-pad" style={field} />
          <TextInput value={dateText} onChangeText={setDateText} placeholder="日期（YYYY-MM-DD）" placeholderTextColor={theme.inkSubtle} style={field} />
        </>
      ) : (
        <>
          <TextInput value={String(ready.netMinor)} onChangeText={(text) => setDraft({ ...ready, netMinor: parseMinor(text) })} placeholder="不含税（分）" placeholderTextColor={theme.inkSubtle} style={field} />
          <TextInput value={String(ready.taxMinor)} onChangeText={(text) => setDraft({ ...ready, taxMinor: parseMinor(text) })} placeholder="税额（分）" placeholderTextColor={theme.inkSubtle} style={field} />
          <TextInput value={String(ready.grossMinor)} onChangeText={(text) => setDraft({ ...ready, grossMinor: parseMinor(text), amountMinor: parseMinor(text) })} placeholder="价税合计（分）" placeholderTextColor={theme.inkSubtle} style={field} />
        </>
      )}
      {kind === "company" ? (
        <View style={styles.linkRow}>
          <Text style={[styles.linkLabel, { color: theme.ink }]}>公私垫付联动</Text>
          <FlowSwitch
            accessibilityLabel="公私垫付联动"
            value={ready.linkPersonalAdvance}
            onValueChange={(linkPersonalAdvance) => setDraft({ ...ready, linkPersonalAdvance })}
          />
        </View>
      ) : null}
      {message !== null ? <Text selectable style={styles.warn}>{message}</Text> : null}
      <SecondaryButton
        kind={kind}
        label="恢复 AI 建议"
        onPress={() => {
          if (saved !== null) {
            setDraft(saved);
            setYuanText(minorToYuan(saved.amountMinor));
            setDateText(saved.txDate);
            setMessage(null);
          }
        }}
      />
      <View style={styles.gap} />
      <PrimaryButton
        kind={kind}
        label="确认入账"
        disabled={!preview.match}
        onPress={() => {
          const posted = props.controller.confirmInvoice({ ...ready, cardId: props.cardId ?? undefined });
          if (!posted.posted) {
            setMessage(`${posted.message} ${posted.requestId}`);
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
  content: { padding: 12 },
  title: { fontSize: 20, fontWeight: typeRole.emphasis, marginBottom: 8 },
  preview: {
    borderRadius: radius.thumb,
    borderWidth: 1,
    minHeight: 140,
    padding: 12,
  },
  previewLarge: { minHeight: 280 },
  photo: { height: 160, width: "100%" },
  photoLarge: { height: 320 },
  zoom: { alignSelf: "flex-end", minHeight: 44, justifyContent: "center" },
  zoomText: { color: color.info, fontWeight: typeRole.emphasis },
  input: { borderRadius: radius.thumb, borderWidth: 1, marginTop: 8, minHeight: 44, paddingHorizontal: 12 },
  linkRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginVertical: 12, minHeight: 44 },
  linkLabel: { fontWeight: typeRole.emphasis },
  warn: { color: color.danger, marginBottom: 8 },
  gap: { height: 8 },
});
