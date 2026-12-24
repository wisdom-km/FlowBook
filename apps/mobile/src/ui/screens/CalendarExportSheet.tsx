import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { ScreenNotice } from "../components/ScreenNotice";
import type { ScreenFailure } from "../model/core5Models";
import { useAppTheme } from "../tokens/ThemeContext";
import { MIN_TOUCH_TARGET, radius, typeRole } from "../tokens/tokens";

interface CalendarExportSheetProps {
  readonly controller: AppController;
  readonly visible: boolean;
  readonly onClose: () => void;
}

export function CalendarExportSheet(props: CalendarExportSheetProps) {
  const theme = useAppTheme();
  const [months, setMonths] = useState<1 | 3>(1);
  const [text, setText] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const run = (channel: "ics" | "gemini_prompt") => {
    const exported = props.controller.exportCalendarRange(months, channel);
    if (!exported.ok) {
      setFailure(exported);
      setText("");
      setCount(null);
      return;
    }
    setFailure(null);
    setText(exported.text);
    setCount(exported.itemCount);
  };
  return (
    <FlowBottomSheet visible={props.visible} onClose={props.onClose}>
      <Text style={[styles.title, { color: theme.ink }]}>导出日历</Text>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" onPress={() => setMonths(1)} style={[styles.pill, { backgroundColor: months === 1 ? theme.primary : theme.card, borderColor: months === 1 ? theme.primary : theme.border }]}>
          <Text style={[styles.name, { color: months === 1 ? theme.onPrimary : theme.ink }]}>本月</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setMonths(3)} style={[styles.pill, { backgroundColor: months === 3 ? theme.primary : theme.card, borderColor: months === 3 ? theme.primary : theme.border }]}>
          <Text style={[styles.name, { color: months === 3 ? theme.onPrimary : theme.ink }]}>未来 3 个月</Text>
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" onPress={() => run("gemini_prompt")} style={styles.hit}>
        <Text style={{ color: theme.primary, fontWeight: typeRole.emphasis }}>生成给 Gemini 的提示词</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => run("ics")} style={styles.hit}>
        <Text style={[styles.name, { color: theme.ink }]}>生成标准 .ics 日历文件</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => {
        void props.controller.shareCalendarFile(months).then((shared) => {
          if (!shared.ok) {
            setFailure(shared);
            return;
          }
          setFailure(null);
          setText(shared.message);
        });
      }} style={styles.hit}>
        <Text style={[styles.name, { color: theme.ink }]}>分享 .ics 文件</Text>
      </Pressable>
      {failure !== null ? <ScreenNotice title="日历没有导出" detail={failure.message} requestId={failure.requestId} /> : null}
      {count === 0 ? <ScreenNotice title="这个范围没有日程" detail="可以换一个月，或先添加订阅。" /> : null}
      {text.length > 0 ? (
        <View style={styles.preview}>
          <Text style={{ color: theme.inkMuted }}>{`共 ${count ?? 0} 条。不要修改任何日期、金额、币种、周期或提前提醒天数。`}</Text>
          <Text selectable style={[styles.body, { color: theme.ink }]}>{text}</Text>
        </View>
      ) : null}
    </FlowBottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: typeRole.emphasis },
  name: { fontWeight: typeRole.emphasis },
  body: { marginTop: 8 },
  row: { flexDirection: "row", gap: 8, marginTop: 8 },
  pill: { borderRadius: radius.pill, borderWidth: 1, justifyContent: "center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12 },
  hit: { justifyContent: "center", minHeight: MIN_TOUCH_TARGET },
  preview: { marginTop: 8 },
});
