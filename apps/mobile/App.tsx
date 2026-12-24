import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { createAppGraph, type AppGraph } from "./src/composition/appGraph";
import { AppErrorBoundary } from "./src/ui/AppErrorBoundary";
import { FlowShell } from "./src/ui/screens/FlowShell";
import { color, typeRole } from "./src/ui/tokens/tokens";

export default function App() {
  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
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

function Boot() {
  const [graph, setGraph] = useState<AppGraph | null>(null);
  const [bootId, setBootId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void createAppGraph().then(
      (value) => {
        if (live) {
          setGraph(value);
        }
      },
      (error: unknown) => {
        if (live) {
          setBootId(bootText(error));
        }
      },
    );
    return () => {
      live = false;
    };
  }, []);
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
