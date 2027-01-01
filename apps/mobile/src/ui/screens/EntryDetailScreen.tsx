import { AssistantAmountCorrection } from "../components/AssistantAmountCorrection";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { GroupedCard, ListRow } from "../components/GroupedCard";
import { MoneyText } from "../components/MoneyText";
import { ScreenNotice } from "../components/ScreenNotice";
import type { EntryDetailModel } from "../model/dailyModels";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { formatDisplayMoney } from "../tokens/moneyFormat";
import { MIN_TOUCH_TARGET, color, radius, typeRole } from "../tokens/tokens";

interface EntryDetailScreenProps {
  readonly controller: AppController;
  readonly entryId: string;
  readonly onClose: () => void;
  readonly onChange: () => void;
}

export function EntryDetailScreen(props: EntryDetailScreenProps) {
  const theme = useAppTheme();
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const [model, setModel] = useState<EntryDetailModel | ScreenFailure | null>(null);
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [refundText, setRefundText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const hidden = props.controller.privacyHidden();
  function reload(entryId = props.entryId): void {
    const next = props.controller.entryDetail(entryId);
    setModel(next);
    if (next.ok) {
      setDescription(next.description);
      setCategoryId(next.categoryId ?? "");
    }
  }
  useEffect(() => {
    reload();
  }, [props.controller, props.entryId]);
  if (model === null) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <ScreenNotice title="正在读取账单" />
      </View>
    );
  }
  if (!model.ok) {
    return (
      <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
        <ScreenNotice title="账单没有打开" detail={model.message} requestId={model.requestId} />
      </View>
    );
  }
  const blocked = model.locked || model.voided;
  const blockReason = model.voided ? "这笔记账已经冲销，不能再改。" : model.locked ? "已封账分录禁止修改。" : null;
  const field = [styles.input, { backgroundColor: theme.canvas, borderColor: theme.border, color: theme.ink }];
  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      {theme.chrome && <ScreenTopBar title={model.description} />}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!theme.chrome && <Text style={[styles.title, { color: theme.ink }]}>{model.description}</Text>}
        <MoneyText amountMinor={model.amountMinor} currency={model.currency} hidden={hidden} size="section" />
        <Text style={{ color: theme.inkMuted }}>{model.pricing?.estimated ? "估算扣款" : model.pricing ? "实际扣款" : model.currency} · 锁定汇率 {model.rateLabel}</Text>
        {model.pricing && <Text style={{ color: theme.inkMuted }}>
          { `原价 ${formatDisplayMoney(model.pricing.originalMinor, model.pricing.originalCurrency, hidden)}` }
          { model.pricing.referenceDate ? ` · 参考 ${model.pricing.referenceDate} · ${model.pricing.referenceSource}` : "" }
        </Text>}
        <Text style={{ color: theme.inkMuted }}>{`入账 ${model.txDate} · 账期 ${model.accrualPeriod}`}</Text>
        <Text style={{ color: theme.inkMuted }}>{model.voided ? "状态：已冲销" : model.locked ? "状态：已封账" : "状态：可纠偏"}</Text>
        <GroupedCard>
          {model.lines.map((line, index) => (
            <ListRow key={`${line.accountName}-${line.direction}-${index}`} last={index === model.lines.length - 1}>
              <Text style={[styles.name, { color: theme.ink }]}>{`${line.direction === "debit" ? "借" : "贷"} ${line.accountName}`}</Text>
              <Text style={{ color: theme.inkMuted }}>{`${formatDisplayMoney(line.amountMinor, line.currency, hidden)} · 汇率 ${line.rateLabel}`}</Text>
            </ListRow>
          ))}
        </GroupedCard>
        <Text style={[styles.label, { color: theme.ink }]}>描述</Text>
        <TextInput value={description} onChangeText={setDescription} editable={!blocked} placeholderTextColor={theme.inkSubtle} style={field} />
        <Text style={[styles.label, { color: theme.ink }]}>分类</Text>
        <TextInput value={categoryId} onChangeText={setCategoryId} editable={!blocked} placeholder="分类编号" placeholderTextColor={theme.inkSubtle} style={field} />
        {blockReason !== null ? <Text style={styles.warn}>{blockReason}</Text> : null}
        {notice !== null ? <Text selectable style={styles.warn}>{notice}</Text> : null}
        <PrimaryButton
          kind={kind}
          label="保存描述与分类"
          disabled={blocked}
          onPress={() => {
            const saved = props.controller.reviseEntry({
              entryId: model.entryId,
              description,
              categoryId: categoryId.trim().length === 0 ? null : categoryId.trim(),
            });
            setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
            if (saved.posted) {
              reload(model.entryId);
              props.onChange();
            }
          }}
        />
        <SecondaryButton
          kind={kind}
          label="恢复 AI 建议"
          disabled={blocked || model.suggestion === null}
          onPress={() => {
            const saved = props.controller.restoreSuggestion(model.entryId);
            setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
            if (saved.posted) {
              reload(model.entryId);
              props.onChange();
            }
          }}
        />
        {model.canCorrectAssistantAmount ? <AssistantAmountCorrection entry={model} controller={props.controller} disabled={blocked || hidden}
          onSaved={entryId => { reload(entryId); props.onChange(); }} /> : null}
        {model.canRefund && !blocked ? <>
          <Text style={[styles.label, { color: theme.ink }]}>发起退款 / AA 冲抵</Text>
          <TextInput value={refundText} onChangeText={setRefundText} editable={!blocked} keyboardType="decimal-pad" placeholder="退款金额" placeholderTextColor={theme.inkSubtle} style={field} />
          <SecondaryButton
            kind={kind}
            label="确认退款"
            disabled={blocked}
            onPress={() => {
              const saved = props.controller.refundEntry({ entryId: model.entryId, amountText: refundText });
              setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
              if (saved.posted) {
                setRefundText("");
                props.onChange();
              }
            }}
          />
        </> : null}
        <Pressable accessibilityRole="button" disabled={blocked} onPress={() => setConfirmVoid(true)} style={styles.hit}>
          <Text style={[styles.voidText, blocked ? { color: theme.inkSubtle } : null]}>红字冲销</Text>
        </Pressable>
        {model.lines.length === 0 ? <ScreenNotice title="这笔记账没有分录行" /> : null}
      </ScrollView>
      <FlowBottomSheet visible={confirmVoid} onClose={() => setConfirmVoid(false)}>
        <Text style={[styles.title, { color: theme.ink }]}>确认红字冲销</Text>
        <Text style={{ color: theme.inkMuted }}>只记一笔相反分录，原账保留。已经冲销或封账的不能再冲。</Text>
        <PrimaryButton
          kind={kind}
          label="确认冲销"
          onPress={() => {
            const saved = props.controller.voidEntry(model.entryId);
            setConfirmVoid(false);
            setNotice(saved.posted ? saved.message : `${saved.message} ${saved.requestId}`);
            if (saved.posted) {
              reload(model.entryId);
              props.onChange();
            }
          }}
        />
      </FlowBottomSheet>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, gap: 8 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  title: { fontSize: 20, fontWeight: typeRole.emphasis },
  label: { fontWeight: typeRole.emphasis, marginTop: 8 },
  name: { fontWeight: typeRole.emphasis },
  input: { borderRadius: radius.thumb, borderWidth: 1, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  warn: { color: color.danger },
  voidText: { color: color.danger, fontWeight: typeRole.emphasis },
});
