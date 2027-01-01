import { useEffect, useState } from "react";
import { Alert, AppState, Pressable, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import type { ReminderEdit } from "../../composition/reminders";
import { useAppTheme } from "../tokens/ThemeContext";

export function DueReminder({ controller, tick, open, refresh }: {
  controller: AppController; tick: number; open: (row: ReminderEdit) => void; refresh: () => void;
}) {
  const theme = useAppTheme();
  const [item, setItem] = useState(() => controller.dueReminder());
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const check = () => setItem(controller.dueReminder());
    check();
    const change = AppState.addEventListener("change", state => {
      if (state === "active") { setLater(false); check(); }
    });
    return () => change.remove();
  }, [controller, tick]);
  if (!item || later || controller.privacyHidden() || item.workspaceId !== controller.currentWorkspace()?.id) return null;
  return <View style={{ backgroundColor: theme.wash, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 10 }}>
    <Pressable style={{ flex: 1, paddingVertical: 8 }} onPress={() => open(item)}>
      <Text style={{ color: theme.primary }}>{item.state === "blocked" ? "通知未发出" : "到期未确认"} · {item.date} {item.time}</Text>
      <Text numberOfLines={2} style={{ color: theme.ink }}>{item.title}</Text>
    </Pressable>
    <Pressable disabled={busy} style={{ paddingVertical: 15 }} onPress={() => setLater(true)}>
      <Text style={{ color: theme.ink }}>稍后</Text>
    </Pressable>
    <Pressable disabled={busy} style={{ paddingVertical: 15 }} onPress={async () => {
      setBusy(true);
      const result = await controller.acknowledgeReminder(item);
      if (!result.ok) Alert.alert("提醒未更新", result.message);
      setBusy(false);
      refresh();
    }}><Text style={{ color: theme.primary }}>✓ 已知晓</Text></Pressable>
  </View>;
}
