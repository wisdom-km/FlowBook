import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { localReminderCategories } from "@flowbook/core";
import type { AppController } from "../../composition/appController";
import type { AlarmStatus, ReminderEdit } from "../../composition/reminders";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { FlowTextField } from "../components/FlowTextField";
import { KeyboardSafeView } from "../components/KeyboardSafeView";
import { ScreenTopBar } from "../components/ScreenTopBar";
import { SegmentedControl } from "../components/SegmentedControl";
import { useAppTheme } from "../tokens/ThemeContext";
import { personalCalendarKinds } from "../tokens/personalCalendarPaint";
import { MIN_TOUCH_TARGET, typeRole } from "../tokens/tokens";

const reminderTypes = localReminderCategories.map(id => ({ id, label: personalCalendarKinds[id].label }));

const financialTypes = [{ id: "reminder", label: "账单提醒" }, { id: "subscription", label: "订阅提醒" }] as const;

const statusText: Record<AlarmStatus, string> = {
  exact: "已保存，系统提醒已排程。",
  approximate: "已保存。系统可能延后通知，可在系统设置允许准时提醒。",
  blocked: "已保存到日历。通知权限或通知类别关闭，当前不会响铃。",
  unavailable: "已保存到日历。此设备当前无法安排通知。",
};

interface ReminderEditorProps {
  readonly controller: AppController;
  readonly input: ReminderEdit;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

export function ReminderEditor(props: ReminderEditorProps) {
  const theme = useAppTheme();
  const kind = props.controller.currentWorkspace()?.type ?? "personal";
  const [draft, setDraft] = useState(props.input);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<AlarmStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  async function save() {
    if (busy) return;
    setBusy(true);
    const result = await props.controller.saveReminder(draft);
    setBusy(false);
    if (!result.ok) { setMessage(result.message); return; }
    setMessage(null);
    setStatus(result.status);
    props.onSaved();
  }

  async function cancel() {
    if (busy || !draft.id || draft.revision === undefined) return;
    setBusy(true);
    const result = await props.controller.cancelReminder({ id: draft.id, workspaceId: draft.workspaceId, revision: draft.revision });
    setBusy(false);
    if (!result.ok) { setMessage(result.message); return; }
    props.onSaved();
    props.onClose();
  }

  return (
    <KeyboardSafeView style={[styles.screen, { backgroundColor: theme.canvas }]}>
      <ScreenTopBar title={draft.financial ? "新增财务提醒" : draft.id ? "提醒事项" : "新增提醒"} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {status === null ? <>
          <FlowTextField label="事项" placeholder="填写提醒事项" value={draft.title} onChangeText={title => setDraft({ ...draft, title })} />
          {kind === "personal" && <View style={styles.typeField}>
            <Text style={{ color: theme.ink, fontWeight: typeRole.emphasis }}>事项类型</Text>
            <SegmentedControl options={draft.financial ? financialTypes : reminderTypes} value={draft.category ?? "reminder"} itemMinHeight={MIN_TOUCH_TARGET}
              onChange={category => setDraft({ ...draft, category })} />
          </View>}
          <FlowTextField label="日期（YYYY-MM-DD）" placeholder="YYYY-MM-DD" value={draft.date} onChangeText={date => setDraft({ ...draft, date })} />
          <FlowTextField label="时间（24 小时制 HH:mm）" placeholder="15:00" value={draft.time} onChangeText={time => setDraft({ ...draft, time, suggestedTime: undefined, needsFutureTime: undefined })} />
          {draft.needsFutureTime && <Text style={{ color: theme.inkMuted }}>当天的建议时间已过，请填写未来时间。</Text>}
          {draft.suggestedTime && <Text style={{ color: theme.inkMuted }}>建议时间 09:00，可修改。若当天已过这个时间，请填写未来时间。</Text>}
          <Text style={{ color: theme.inkMuted }}>{`本机时间${zone ? ` · ${zone}` : ""}。${draft.financial ? "只保存本机提醒，流水和周期订阅保持原样。" : "仅提醒事项。"}`}</Text>
          <PrimaryButton kind={kind} label="保存提醒" disabled={busy} onPress={() => { void save(); }} />
          {draft.id && <SecondaryButton kind={kind} label="取消此提醒" disabled={busy} onPress={() => {
            Alert.alert("取消此提醒？", "事项会从日历移除。", [
              { text: "返回", style: "cancel" }, { text: "取消提醒", style: "destructive", onPress: () => { void cancel(); } },
            ]);
          }} />}
        </> : <>
          <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>{draft.financial ? statusText[status].replace("已保存到日历", "已保存本机提醒") : statusText[status]}</Text>
          {status === "blocked" && <SecondaryButton kind={kind} label="开启本机通知" onPress={() => {
            void props.controller.allowReminderNotifications().then(setStatus);
          }} />}
          {status === "approximate" && <SecondaryButton kind={kind} label="系统准时提醒设置" onPress={() => {
            void props.controller.exactReminderSettings().then(opened => {
              if (!opened) setMessage("无法打开系统设置。");
            });
          }} />}
        </>}
        {message && <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>{message}</Text>}
        <SecondaryButton kind={kind} label={status === null ? "返回" : "完成"} disabled={busy} onPress={props.onClose} />
      </ScrollView>
    </KeyboardSafeView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12 },
  typeField: { gap: 6 },
});
