import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, AppState, StyleSheet, Text, View } from "react-native";
import type { AppController } from "../../composition/appController";
import { shouldRelockOnForeground } from "./biometricRelock";
import { PrimaryButton } from "../components/FlowButtons";
import { ScreenNotice } from "../components/ScreenNotice";
import { useAppTheme } from "../tokens/ThemeContext";
import { typeRole } from "../tokens/tokens";

interface BiometricGateProps {
  readonly controller: AppController;
  readonly children: ReactNode;
}

type Phase = "checking" | "open" | "locked" | "notice";

export function BiometricGate(props: BiometricGateProps) {
  const theme = useAppTheme();
  const [phase, setPhase] = useState<Phase>("checking");
  const [detail, setDetail] = useState("请验证指纹或面容后再查看账本。");
  const [requestId, setRequestId] = useState<string | undefined>(undefined);
  const previous = useRef(AppState.currentState);
  useEffect(() => {
    let latest = 0;
    let live = true;
    const refresh = () => {
      const check = ++latest;
      void props.controller.readBiometricStatus().then((status) => {
        if (!live || check !== latest) {
          return;
        }
        if (!status.ok) {
          setPhase("locked");
          setDetail(status.message);
          return;
        }
        if (status.locked) {
          setPhase("locked");
          setDetail("请验证指纹或面容后再查看账本。");
          return;
        }
        if (status.enabled && !status.available) {
          setPhase("notice");
          setDetail("这台设备没有可用的生物识别，账本没有锁死。");
          return;
        }
        setPhase("open");
      }).catch(() => {
        if (!live || check !== latest) return;
        setPhase("locked");
        setDetail("暂时无法读取解锁状态，请重试。");
      });
    };
    refresh();
    const sub = AppState.addEventListener("change", (next) => {
      const prior = previous.current;
      previous.current = next;
      if (next === "background") latest++;
      if (shouldRelockOnForeground(prior, next)) {
        props.controller.relockBiometric();
      }
      if (next === "active") {
        refresh();
      }
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, [props.controller]);
  if (phase === "checking") {
    return <View style={[styles.fill, { backgroundColor: theme.canvas }]}><ActivityIndicator color={theme.ink} /></View>;
  }
  if (phase === "locked") {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        <Text style={[styles.title, { color: theme.ink }]}>账本已锁定</Text>
        <Text style={[styles.muted, { color: theme.inkMuted }]}>{detail}</Text>
        <PrimaryButton
          kind="personal"
          label="验证并打开"
          onPress={() => {
            void props.controller.unlockBiometric().then((result) => {
              if (!result.ok) {
                setRequestId(result.requestId);
                setDetail(result.message);
                return;
              }
              setRequestId(undefined);
              setPhase("open");
            }).catch(() => setDetail("验证未完成，请重试。"));
          }}
        />
        {requestId !== undefined ? <ScreenNotice title="还没有解锁" detail={detail} requestId={requestId} /> : null}
      </View>
    );
  }
  return (
    <View style={[styles.open, { backgroundColor: theme.canvas }]}>
      {phase === "notice" ? (
        <View style={styles.noticeWrap}>
          <ScreenNotice title="生物识别不可用" detail={detail} />
        </View>
      ) : null}
      {props.children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: "center", padding: 12 },
  open: { flex: 1 },
  noticeWrap: { padding: 12 },
  title: { fontSize: 22, fontWeight: typeRole.emphasis, textAlign: "center" },
  muted: { marginVertical: 12, textAlign: "center" },
});
