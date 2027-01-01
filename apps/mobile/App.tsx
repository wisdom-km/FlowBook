import { useEffect, useState } from "react";
import { ActivityIndicator, AppState, Linking, Platform, Pressable, StatusBar, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as Font from "expo-font";
import { createAppGraph, type AppGraph, type AppSpace } from "./src/composition/appGraph";
import type { ReminderTarget } from "./src/composition/reminders";
import { AppErrorBoundary } from "./src/ui/AppErrorBoundary";
import { FlowShell } from "./src/ui/screens/FlowShell";
import { color, typeRole } from "./src/ui/tokens/tokens";

export default function App() {
  const [space, setSpace] = useState<AppSpace>("main");
  const [liveTest, setLiveTest] = useState(false);
  const [revision, setRevision] = useState(0);
  const [resetNotice, setResetNotice] = useState(false);
  const [target, setTarget] = useState<ReminderTarget | null>(null);
  useEffect(() => {
    const accept = (url: string | null | undefined) => {
      const match = /^flowbook-reminder:\/\/(main|test)\/([A-Za-z0-9_-]{1,100})\/([A-Za-z0-9_-]{1,100})$/.exec(url ?? "");
      if (!match?.[2] || !match[3]) return;
      const next = match[1] === "test" ? "test" : "main";
      setTarget({ space: next, workspaceId: match[2], id: match[3] });
      setLiveTest(false);
      setSpace(next);
    };
    let live = true;
    const listener = Linking.addEventListener("url", event => {
      live = false;
      accept(event.url);
    });
    void Linking.getInitialURL().then(url => { if (live) accept(url); }, () => undefined);
    return () => { live = false; listener.remove(); };
  }, []);
  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        {/* RN 0.88 的 StatusBar 已去掉 backgroundColor 与 translucent；主题里状态栏已是透明，这里只把图标改成深色。 */}
        <StatusBar barStyle="dark-content" />
        <Boot key={`${space}:${revision}:${liveTest}`} liveTest={liveTest} space={space} enter={() => { setLiveTest(false); setSpace("test"); }} enterLive={() => { setLiveTest(true); setSpace("test"); }} exit={() => { setLiveTest(false); setResetNotice(false); setSpace("main"); }}
          reminderTarget={target?.space === space ? target : null} onReminderOpened={() => setTarget(null)}
          resetNotice={resetNotice} afterReset={() => { setLiveTest(false); setTarget(null); setResetNotice(space === "test"); setRevision(value => value + 1); }} />
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}

function bootText(error: unknown): string {
  if (error instanceof Error && error.name === "BootFailure") {
    return error.message;
  }
  return "启动没有完成。";
}

function loadOpenFonts(): Promise<void> {
  return Font.loadAsync({
    Inter: require("./assets/fonts/Inter-Regular.ttf"),
    "Inter-Bold": require("./assets/fonts/Inter-Bold.ttf"),
  });
}

function Boot(props: { liveTest: boolean; enterLive: () => void; space: AppSpace; enter: () => void; exit: () => void; afterReset: (cleanupPending: boolean) => void; resetNotice: boolean; reminderTarget: ReminderTarget | null; onReminderOpened: () => void }) {
  const [graph, setGraph] = useState<AppGraph | null>(null);
  const [bootId, setBootId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let opened: AppGraph | null = null;
    void Promise.allSettled([loadOpenFonts(), createAppGraph(props.space, { liveTest: props.liveTest })]).then((settled) => {
      if (!live) {
        const stale = settled[1];
        if (stale?.status === "fulfilled") stale.value.dispose();
        return;
      }
      const fonts = settled[0];
      const booted = settled[1];
      if (booted === undefined || booted.status === "rejected") {
        setBootId(props.liveTest ? "联网测试未开启。请在正式空间保存方舟 Kimi K3.2 Flash、密钥和流式 JSON 设置，再试一次。" : bootText(booted?.status === "rejected" ? booted.reason : "启动没有完成。"));
        return;
      }
      if (fonts?.status === "rejected") {
        const name = fonts.reason instanceof Error ? fonts.reason.name : "Error";
        booted.value.logger.warn("font_load_failed", `font_${Date.now()}`, "mobile.ui", { reason_code: name });
      }
      opened = booted.value;
      setGraph(booted.value);
    });
    return () => {
      live = false;
      opened?.dispose();
    };
  }, [props.space, props.liveTest]);
  useEffect(() => {
    if (graph === null) {
      return;
    }
    const removeErrorCapture = graph.attachErrorCapture(Platform.OS);
    void graph.controller.syncReminders();
    const state = AppState.addEventListener("change", value => {
      if (value === "active") void graph.controller.syncReminders();
    });
    return () => { state.remove(); removeErrorCapture(); };
  }, [graph]);
  if (bootId !== null) {
    return (
      <SafeAreaView style={styles.boot}>
        <Text selectable style={styles.bootText}>{bootId}</Text>
        {props.space === "test" && <Pressable accessibilityRole="button" style={styles.returnLink} onPress={props.exit}>
          <Text style={styles.bootText}>返回正式空间</Text>
        </Pressable>}
      </SafeAreaView>
    );
  }
  if (graph === null) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator color={color.ink} />
      </View>
    );
  }
  return (
    <AppErrorBoundary logger={graph.logger}>
      <View style={{ flex: 1 }}>
        {props.space === "test" && <SafeAreaView edges={["top"]} style={{ backgroundColor: "#77530B", paddingHorizontal: 12 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="退出测试空间，返回正式空间" onPress={props.exit}
            style={{ minHeight: 48, justifyContent: "center" }}>
            <Text style={{ color: "#FFFFFF", fontWeight: "700" }}>{props.liveTest ? "测试空间 · Kimi 联网中" : "测试空间 · 本机合成数据"}　返回正式空间</Text>
            {(props.resetNotice || graph.testData?.cleanupPending) && <Text style={{ color: "#FFFFFF" }}>
              {graph.testData?.cleanupPending ? "旧测试文件待清理，下次进入再试。" : "测试业务数据已重置。"}
            </Text>}
          </Pressable>
        </SafeAreaView>}
        <FlowShell controller={graph.controller} reminderTarget={props.reminderTarget} onReminderOpened={props.onReminderOpened} testSpace={{ mode: props.space, liveTest: props.liveTest, enterLive: props.enterLive, enter: props.enter, exit: props.exit,
          afterReset: props.afterReset, service: graph.testData }} />
      </View>
    </AppErrorBoundary>
  );
}

const styles = {
  boot: { alignItems: "center" as const, backgroundColor: color.canvas, flex: 1, justifyContent: "center" as const, padding: 24 },
  returnLink: { minHeight: 48, justifyContent: "center" as const },
  bootText: { color: color.ink, fontWeight: typeRole.emphasis },
};
