import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, StatusBar, Text, View } from "react-native";
import { APP_VERSION } from "@flowbook/core";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as Font from "expo-font";
import { installGlobalErrorCapture } from "./src/adapters/logging/globalErrorCapture";
import { createAppGraph, type AppGraph } from "./src/composition/appGraph";
import { AppErrorBoundary } from "./src/ui/AppErrorBoundary";
import { FlowShell } from "./src/ui/screens/FlowShell";
import { color, typeRole } from "./src/ui/tokens/tokens";

export default function App() {
  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        {/* RN 0.88 的 StatusBar 已去掉 backgroundColor 与 translucent；主题里状态栏已是透明，这里只把图标改成深色。 */}
        <StatusBar barStyle="dark-content" />
        <Boot />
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

function Boot() {
  const [graph, setGraph] = useState<AppGraph | null>(null);
  const [bootId, setBootId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.allSettled([loadOpenFonts(), createAppGraph()]).then((settled) => {
      if (!live) {
        return;
      }
      const fonts = settled[0];
      const booted = settled[1];
      if (booted === undefined || booted.status === "rejected") {
        setBootId(bootText(booted?.status === "rejected" ? booted.reason : "启动没有完成。"));
        return;
      }
      if (fonts?.status === "rejected") {
        const name = fonts.reason instanceof Error ? fonts.reason.name : "Error";
        booted.value.logger.warn("font_load_failed", `font_${Date.now()}`, "mobile.ui", { reason_code: name });
      }
      setGraph(booted.value);
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (graph === null) {
      return;
    }
    return installGlobalErrorCapture({
      logger: graph.logger,
      platform: Platform.OS,
      appVersion: APP_VERSION,
      makeRequestId: () => `err_${Date.now()}`,
    });
  }, [graph]);
  if (bootId !== null) {
    return (
      <SafeAreaView style={styles.boot}>
        <Text selectable style={styles.bootText}>{bootId}</Text>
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
      <FlowShell controller={graph.controller} />
    </AppErrorBoundary>
  );
}

const styles = {
  boot: { alignItems: "center" as const, backgroundColor: color.canvas, flex: 1, justifyContent: "center" as const, padding: 24 },
  bootText: { color: color.ink, fontWeight: typeRole.emphasis },
};
