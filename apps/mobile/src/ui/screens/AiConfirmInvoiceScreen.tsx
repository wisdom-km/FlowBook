import { ScreenTopBar } from "../components/ScreenTopBar";
import { formatMinorDigits, localDay, minorScale, parseDecimalToMinor, type CurrencyCode } from "@flowbook/core";
import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import type { AppController, InvoiceConfirmInput } from "../../composition/appController";
import { FlowSwitch } from "../components/FlowSwitch";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { SemanticBadge } from "../components/SemanticBadge";
import { chatSurface } from "../tokens/chatSurface";
import { useAppTheme } from "../tokens/ThemeContext";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { color, radius, tabularNums, typeRole } from "../tokens/tokens";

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

function parseYuanToMinor(raw: string, scale: 0 | 2): number {
  return parseDecimalToMinor(raw, scale) ?? 0;
}

function minorDigits(minor: number, scale: 0 | 2): string {
  const safe = Number.isSafeInteger(minor) && minor > 0 ? minor : 0;
  return formatMinorDigits(safe, scale);
}

function InvoiceField({ label, ...input }: TextInputProps & { readonly label: string }) {
  const theme = useAppTheme();
  return (
    <View>
      <Text importantForAccessibility="no" style={[styles.fieldLabel, { color: theme.ink }]}>{label}</Text>
      <TextInput {...input} accessibilityLabel={label} placeholderTextColor={chatSurface.muted} />
    </View>
  );
}

export function AiConfirmInvoiceScreen(props: AiConfirmInvoiceScreenProps) {
  const theme = useAppTheme();
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  const saved = props.cardId === null ? null : props.controller.suggestion(props.cardId);
  const currency: CurrencyCode = saved?.currency ?? workspace?.baseCurrency ?? "CNY";
  const scale = minorScale(currency);
  const now = new Date();
  const today = kind === "personal" ? localDay(now) : now.toISOString().slice(0, 10);
  const choices = props.controller.accountChoices();
  const payment = choices.find((item) => item.includeInNetWorth && item.groupKind === "liquid")?.id ?? "";
  const category = choices.find((item) => !item.includeInNetWorth && item.name ===
    (saved?.direction === "income" ? "日常收入" : "日常支出"))?.id ??
    (saved?.direction === "income" ? "" : choices.find((item) => !item.includeInNetWorth)?.id ?? "");
  const seeded = saved ?? blank(today);
  const [draft, setDraft] = useState<InvoiceConfirmInput>(seeded);
  const [yuanText, setYuanText] = useState(minorDigits(seeded.amountMinor, scale));
  const [dateText, setDateText] = useState(seeded.txDate);
  const [zoomed, setZoomed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const paymentCurrency = saved?.paymentCurrency;
  const baseCurrency = workspace?.baseCurrency ?? "CNY";
  const paymentScale = minorScale(paymentCurrency ?? currency);
  const baseScale = minorScale(baseCurrency);
  const [actualText, setActualText] = useState(seeded.settledAmountMinor ? minorDigits(seeded.settledAmountMinor, paymentScale) : "");
  const [bookText, setBookText] = useState("");
  const [acceptedEstimate, setAcceptedEstimate] = useState<string | null>(null);
  const [reference, setReference] = useState<{ key: string; value: Awaited<ReturnType<AppController["quoteInvoiceSettlement"]>> } | null>(null);
  const accountsReady = {
    paymentAccountId: draft.paymentAccountId.length > 0 ? draft.paymentAccountId : draft.accountRequired ? "" : payment,
    categoryAccountId: draft.categoryAccountId.length > 0 ? draft.categoryAccountId : category,
  };
  const yuanMinor = parseYuanToMinor(yuanText, scale);
  const simpleAmount = kind === "personal" || draft.direction === "income" || Boolean(paymentCurrency);
  const edit: InvoiceConfirmInput = simpleAmount
    ? { ...draft, ...accountsReady, txDate: dateText, amountMinor: yuanMinor, netMinor: yuanMinor, taxMinor: 0, grossMinor: yuanMinor }
    : { ...draft, ...accountsReady, txDate: dateText };
  const quoteKey = JSON.stringify([props.cardId, workspace?.id, edit.txDate, edit.amountMinor, edit.paymentAccountId]);
  const quote = reference?.key === quoteKey ? reference.value : null;
  useEffect(() => {
    if (!paymentCurrency || !edit.paymentAccountId || !edit.amountMinor || !/^\d{4}-\d{2}-\d{2}$/.test(edit.txDate)) return;
    let live = true;
    const timer = setTimeout(() => {
      void props.controller.quoteInvoiceSettlement({ ...edit, cardId: props.cardId ?? undefined }).then(value => {
        if (live) setReference({ key: quoteKey, value });
      });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [quoteKey, paymentCurrency, props.controller]);
  const useFxEstimate = acceptedEstimate === quoteKey && quote !== null && actualText.trim() === "" && bookText.trim() === "";
  const settledAmountMinor = parseYuanToMinor(actualText, paymentScale);
  const bookAmountMinor = parseYuanToMinor(bookText, baseScale);
  const ready = paymentCurrency ? {
    ...edit, useFxEstimate,
    settledAmountMinor: settledAmountMinor || undefined,
    bookAmountMinor: bookAmountMinor || undefined,
  } : edit;
  const settlementReady = !paymentCurrency || useFxEstimate || (settledAmountMinor > 0 &&
    (paymentCurrency === baseCurrency || (bookText.trim() ? bookAmountMinor > 0 : quote !== null)));
  const preview = props.controller.previewInvoice(ready);
  const field = [styles.input, { fontVariant: tabularNums, backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }];
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
    {theme.chrome && <ScreenTopBar title={draft.direction === "income" ? "确认收入" : "确认入账"} />}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {!theme.chrome && <Text style={[styles.title, { color: theme.ink }]}>{draft.direction === "income" ? "确认收入" : "确认入账"}</Text>}
      <View style={[styles.preview, { backgroundColor: theme.card, borderColor: theme.border }, zoomed ? styles.previewLarge : null]}>
        {saved?.currency && <Text style={{ color: theme.ink, fontVariant: tabularNums }}>原币 {currency} · 账本 {workspace?.baseCurrency}{saved.pdfSource ? ` · PDF 第 ${saved.pdfSource.page}/${saved.pdfSource.total} 页（本次仅显示页码，未展示原件，未归档）` : ""}</Text>}
        {ready.imageUri ? (
          <Image source={{ uri: ready.imageUri }} resizeMode="contain" style={[styles.photo, zoomed ? styles.photoLarge : null]} />
        ) : (
          <Text style={{ color: theme.inkMuted }}>请核对原始票据，原图不进入对话。</Text>
        )}
      </View>
      {ready.imageUri && <Pressable accessibilityRole="button" accessibilityLabel={zoomed ? "收起预览" : "点击放大"} onPress={() => setZoomed((value) => !value)} style={styles.zoom}>
        <Text style={styles.zoomText}>{zoomed ? "收起预览" : "点击放大"}</Text>
      </Pressable>}
      <SemanticBadge tone={preview.match ? "success" : "danger"} label={simpleAmount ? (preview.match ? "请核对交易金额" : "交易金额待核对") : preview.message} dot />
      <InvoiceField label="摘要" value={ready.description} placeholder="填写摘要"
        onChangeText={(description) => setDraft({ ...ready, description })} style={field} />
      {simpleAmount ? (
        <InvoiceField label={`${paymentCurrency ? "原价" : "金额"}（${currency}${currency === "CNY" ? " 元" : ""}）`}
          value={yuanText} onChangeText={setYuanText} placeholder={scale === 0 ? "1500" : "38.50"}
          keyboardType="decimal-pad" style={field} />
      ) : (
        <>
          <InvoiceField label={`不含税（${currency} 最小单位）`} value={String(ready.netMinor)}
            onChangeText={(text) => setDraft({ ...ready, netMinor: parseMinor(text) })} keyboardType="number-pad" style={field} />
          <InvoiceField label={`税额（${currency} 最小单位）`} value={String(ready.taxMinor)}
            onChangeText={(text) => setDraft({ ...ready, taxMinor: parseMinor(text) })} keyboardType="number-pad" style={field} />
          <InvoiceField label={`价税合计（${currency} 最小单位）`} value={String(ready.grossMinor)}
            onChangeText={(text) => setDraft({ ...ready, grossMinor: parseMinor(text), amountMinor: parseMinor(text) })}
            keyboardType="number-pad" style={field} />
        </>
      )}
      <InvoiceField label="交易日期（YYYY-MM-DD）" value={dateText} onChangeText={setDateText}
        placeholder="YYYY-MM-DD" style={field} />
      {draft.accountRequired && <View>
        <Text style={{ color: theme.ink }}>{draft.direction === "income" ? "收款账户" : "支付账户"}</Text>
        {choices.filter(item => item.includeInNetWorth && item.groupKind === "liquid" && item.currency === (paymentCurrency ?? currency)).map(item => (
          <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked: accountsReady.paymentAccountId === item.id }}
            onPress={() => setDraft({ ...draft, paymentAccountId: item.id })} style={field}>
            <Text style={{ color: theme.ink }}>{accountsReady.paymentAccountId === item.id ? "✓ " : ""}{item.name}{paymentCurrency ? ` · ${item.currency}` : ""}</Text>
          </Pressable>
        ))}
        {accountsReady.paymentAccountId === "" && <Text style={styles.warn}>请选择对应币种的资金账户。</Text>}
      </View>}
      {paymentCurrency && <View>
        <InvoiceField label={`实际扣款（${paymentCurrency}）`} value={actualText}
          onChangeText={(text) => { setAcceptedEstimate(null); setActualText(text); }} keyboardType="decimal-pad" style={field} />
        {paymentCurrency !== baseCurrency && <InvoiceField label={`手填本位币金额（${baseCurrency}）`} value={bookText}
          onChangeText={(text) => { setAcceptedEstimate(null); setBookText(text); }} keyboardType="decimal-pad" style={field} />}
        {quote ? <>
          <Text style={{ color: theme.ink }}>{`参考估算 ${formatDisplayMoney(quote.settledMinor, paymentCurrency, false)} · 本位币 ${formatDisplayMoney(quote.bookMinor, baseCurrency, false)}`}</Text>
          <Text style={{ color: theme.inkMuted }}>{`汇率日期 ${quote.date} · 来源 ${quote.source} · 请核对银行实际扣款`}</Text>
          {!actualText.trim() && !bookText.trim() && <SecondaryButton kind={kind} label={useFxEstimate ? "已选用参考估算" : "采用参考估算"}
            onPress={() => setAcceptedEstimate(useFxEstimate ? null : quoteKey)} />}
        </> : <Text style={{ color: theme.inkMuted }}>{reference?.key === quoteKey ? "缺少可信交易日汇率，请手填金额。" : "选定账户与日期后可查询交易日参考汇率。"}</Text>}
      </View>}
      {kind === "company" && draft.direction !== "income" && !paymentCurrency ? (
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
            setYuanText(minorDigits(saved.amountMinor, scale));
            setDateText(saved.txDate);
            setActualText(saved.settledAmountMinor ? minorDigits(saved.settledAmountMinor, paymentScale) : "");
            setBookText("");
            setAcceptedEstimate(null);
            setMessage(null);
          }
        }}
      />
      <View style={styles.gap} />
      <PrimaryButton
        kind={kind}
        label={draft.direction === "income" ? "确认收入" : "确认入账"}
        disabled={!settlementReady || !preview.match || (draft.accountRequired === true && !accountsReady.paymentAccountId)}
        onPress={() => {
          if (props.cardId && !saved) { setMessage("草稿已失效，请返回待确认列表。"); return; }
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
  fieldLabel: { fontWeight: typeRole.emphasis, marginTop: 12 },
  input: { borderRadius: radius.thumb, borderWidth: 1, marginTop: 8, minHeight: 44, paddingHorizontal: 12 },
  linkRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginVertical: 12, minHeight: 44 },
  linkLabel: { fontWeight: typeRole.emphasis },
  warn: { color: color.danger, marginBottom: 8 },
  gap: { height: 8 },
});
