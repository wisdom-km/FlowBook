import { Linking, NativeModules, PermissionsAndroid, Platform } from "react-native";
import type { AlarmStatus, ReminderAlarmPort } from "../../composition/reminders";

interface NativeReminders {
  reconcile(scope: "main" | "test", expectedId: string | null): Promise<AlarmStatus>;
  exactSettings(): Promise<void>;
}

export function openAndroidReminders(scope: "main" | "test"): ReminderAlarmPort | undefined {
  const module = Platform.OS === "android" ? NativeModules.FlowReminder as NativeReminders | undefined : undefined;
  if (!module) return undefined;
  return {
    reconcile: expectedId => module.reconcile(scope, expectedId ?? null),
    exactSettings: () => module.exactSettings(),
    async allowNotifications() {
      if (Number(Platform.Version) >= 33) {
        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (result === PermissionsAndroid.RESULTS.GRANTED) return;
        if (result !== PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return;
      }
      await Linking.openSettings();
    },
  };
}
