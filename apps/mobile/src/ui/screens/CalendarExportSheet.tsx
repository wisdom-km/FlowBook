import { useMemo, useState } from "react";
import { Clipboard, ScrollView, useWindowDimensions, Pressable, StyleSheet, Text, View } from "react-native";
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
  const { height } = useWindowDimensions();
  const [channel, setChannel] = useState<"ics" | "gemini_prompt">("gemini_prompt");
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState<ScreenFailure | null>(null);
  const workspace = props.controller.currentWorkspace()?.id;
  const result = useMemo(() => props.visible ? props.controller.exportCalendarRange(months, channel) : null,
    [props.visible, props.controller, workspace, months, channel]);
  if (!result) return null;
  const prompt = channel === "gemini_prompt";
  const clear = () => { setNotice(""); setFailure(null); };
  return (
    <FlowBottomSheet visible={props.visible} onClose={() => { clear(); props.onClose(); }}>
      <ScrollView style={{ maxHeight: height * 0.76 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 6 }}>
        <Text style={[styles.title, { color: theme.ink }]}>导出日历</Text>
        <Text style={{ color: theme.inkMuted }}>包含当前账本全部分类的日程和未完成提醒。所选月份按本机日期计算。</Text>
        <View style={styles.row}>
          {([1, 3] as const).map(n => (
            <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: months === n }}
              onPress={() => { clear(); setMonths(n); }}
              style={[styles.pill, { backgroundColor: months === n ? theme.primary : theme.surfaceSubtle }]}>
              <Text style={[styles.name, { color: months === n ? theme.onPrimary : theme.ink }]}>{n === 1 ? "本月" : "本月及后两月"}</Text>
            </Pressable>
          ))}
        </View>
        {!result.ok ? <ScreenNotice title="日历没有导出" detail={result.message} requestId={result.requestId} />
        : result.itemCount === 0 ? <ScreenNotice title="这个范围没有日程" detail="可扩大范围，或返回「流水 → 日历」添加提醒。" />
        : <>
          <View style={styles.row}>
            {(["gemini_prompt", "ics"] as const).map(value => (
              <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: value === channel }}
                onPress={() => { clear(); setChannel(value); }}
                style={[styles.pill, { backgroundColor: value === channel ? theme.surfaceSubtle : theme.card }]}>
                <Text style={[styles.name, { color: channel === value ? theme.primary : theme.inkMuted }]}>{value === "ics" ? ".ics 文件" : "Gemini 提示词"}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ color: theme.inkMuted }}>共 {result.itemCount} 条 · 含日程名称和金额，分享前请核对。</Text>
          <Pressable accessibilityRole="button" style={[styles.pill, { backgroundColor: theme.primary }]} onPress={() => {
            clear();
            if (prompt) {
              Clipboard.setString(result.text);
              setNotice("已复制，可粘贴到 Gemini。");
              return;
            }
            void props.controller.shareCalendarFile(months).then(shared => {
              if (!shared.ok) setFailure(shared);
              else setNotice(shared.message);
            }).catch(() => setNotice("未能打开分享，请重试。"));
          }}>
            <Text style={[styles.name, {color: theme.onPrimary}]}>{prompt ? "复制提示词" : "生成并分享 .ics 文件"}</Text>
          </Pressable>
          {notice ? <Text accessibilityLiveRegion="polite" style={{ color: theme.primary }}>{notice}</Text> : null}
          {failure && <ScreenNotice title="分享失败" detail={failure.message} requestId={failure.requestId} />}
          <Text selectable style={{ color: theme.ink, lineHeight: 23, padding: 12, borderRadius: 14, backgroundColor: theme.surfaceSubtle }}>{result.text}</Text>
        </>}
        <Pressable accessibilityRole="button" style={styles.pill} onPress={() => {clear(); props.onClose();}}>
          <Text style={[styles.name, { color: theme.ink }]}>关闭</Text>
        </Pressable>
      </ScrollView>
    </FlowBottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 21, fontWeight: typeRole.emphasis },
  name: { textAlign: "center", fontWeight: typeRole.emphasis },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { flexGrow: 1, borderRadius: radius.pill, justifyContent: "center", alignItems:"center", minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 12, paddingVertical: 8 },
});
