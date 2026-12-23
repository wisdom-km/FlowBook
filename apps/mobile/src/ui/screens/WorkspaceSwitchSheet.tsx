import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { AppController, SwitchPreview } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { WorkspacePill } from "../components/WorkspacePill";
import type { ScreenFailure } from "../model/core5Models";
import { color, typeRole } from "../tokens/tokens";

interface WorkspaceSwitchSheetProps {
  readonly controller: AppController;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onSwitched: () => void;
}

export function WorkspaceSwitchSheet(props: WorkspaceSwitchSheetProps) {
  const current = props.controller.currentWorkspace();
  const targets = props.controller.otherWorkspaces();
  const [targetId, setTargetId] = useState<string | null>(null);
  const [preview, setPreview] = useState<SwitchPreview | ScreenFailure | null>(null);
  useEffect(() => {
    if (!props.visible) {
      setTargetId(null);
      setPreview(null);
      props.controller.cancelSwitch();
      return;
    }
    setTargetId(props.controller.otherWorkspaces()[0]?.id ?? null);
  }, [props.visible, props.controller]);
  useEffect(() => {
    if (!props.visible || targetId === null) {
      return;
    }
    setPreview(props.controller.requestSwitch(targetId));
  }, [props.visible, targetId, props.controller]);
  const ready = preview !== null && preview.ok ? preview : null;
  return (
    <FlowBottomSheet visible={props.visible} onClose={props.onClose}>
      <Text style={styles.title}>确认切换账本</Text>
      {current === null ? <Text style={styles.body}>还没有账本。</Text> : null}
      {current !== null ? (
        <View style={styles.block}>
          <Text style={styles.label}>当前</Text>
          <WorkspacePill kind={current.type} name={current.name} onPress={() => undefined} />
        </View>
      ) : null}
      {targets.length === 0 ? <Text style={styles.body}>还没有另一个账本。</Text> : null}
      {targets.map((target) => (
        <View key={target.id} style={styles.block}>
          <Text style={styles.label}>目标</Text>
          <WorkspacePill kind={target.type} name={target.name} onPress={() => setTargetId(target.id)} />
        </View>
      ))}
      {preview !== null && !preview.ok ? <Text selectable style={styles.warn}>{`${preview.message} ${preview.requestId}`}</Text> : null}
      {ready !== null ? <Text style={styles.note}>{ready.note}</Text> : null}
      <PrimaryButton
        kind={ready?.targetKind ?? current?.type ?? "personal"}
        label={ready === null ? "" : `确认切换到${ready.targetName}`}
        onPress={() => {
          const done = props.controller.confirmSwitch();
          if (done.ok) {
            props.onSwitched();
          }
        }}
      />
      <View style={styles.gap} />
      <SecondaryButton kind={current?.type ?? "personal"} label="取消" onPress={props.onClose} />
    </FlowBottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { color: color.ink, fontSize: 18, fontWeight: typeRole.emphasis, marginBottom: 8 },
  label: { color: color.inkMuted, marginBottom: 4 },
  body: { color: color.ink, marginBottom: 8 },
  block: { marginBottom: 10 },
  note: { color: color.inkMuted, marginBottom: 12 },
  warn: { color: color.danger, marginBottom: 8 },
  gap: { height: 8 },
});
