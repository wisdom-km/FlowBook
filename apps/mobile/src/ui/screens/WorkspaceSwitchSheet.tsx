import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Building2, Check, User } from "lucide-react-native";
import type { AppController, SwitchPreview } from "../../composition/appController";
import { FlowBottomSheet } from "../components/FlowBottomSheet";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import type { ScreenFailure } from "../model/core5Models";
import { ICON_STROKE, MIN_TOUCH_TARGET, color, radius, typeRole, workspaceTheme, type WorkspaceKind } from "../tokens/tokens";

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
        <View style={styles.group}>
          <Text style={styles.label}>当前账本</Text>
          <BookCard kind={current.type} name={current.name} selected={false} onPress={() => undefined} />
        </View>
      ) : null}
      {targets.length === 0 ? <Text style={styles.body}>还没有另一个账本。</Text> : null}
      {targets.length > 0 ? <Text style={styles.label}>目标账本</Text> : null}
      {targets.map((target) => (
        <BookCard key={target.id} kind={target.type} name={target.name} selected={target.id === targetId} onPress={() => setTargetId(target.id)} />
      ))}
      {preview !== null && !preview.ok ? <Text selectable style={styles.warn}>{`${preview.message} ${preview.requestId}`}</Text> : null}
      {ready !== null ? <Text style={styles.note}>{ready.note}</Text> : null}
      <View style={styles.actions}>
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
        <SecondaryButton kind={current?.type ?? "personal"} label="取消" onPress={props.onClose} />
      </View>
    </FlowBottomSheet>
  );
}

function BookCard(props: { readonly kind: WorkspaceKind; readonly name: string; readonly selected: boolean; readonly onPress: () => void }) {
  const theme = workspaceTheme(props.kind);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      style={[styles.card, props.selected ? { borderColor: theme.primary, backgroundColor: theme.wash } : null]}
    >
      <View style={[styles.icon, { backgroundColor: theme.wash }]}>
        {props.kind === "company"
          ? <Building2 color={theme.primary} size={18} strokeWidth={ICON_STROKE} />
          : <User color={theme.primary} size={18} strokeWidth={ICON_STROKE} />}
      </View>
      <Text style={styles.name}>{props.name}</Text>
      {theme.goldBg !== null && theme.goldInk !== null ? (
        <View style={[styles.gold, { backgroundColor: theme.goldBg }]}>
          <Text style={[styles.goldText, { color: theme.goldInk }]}>公司</Text>
        </View>
      ) : null}
      <View style={styles.spacer} />
      {props.selected ? <Check color={theme.primary} size={18} strokeWidth={ICON_STROKE} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { color: color.ink, fontSize: 18, fontWeight: typeRole.emphasis },
  label: { color: color.inkMuted, marginTop: 8 },
  body: { color: color.ink },
  note: { color: color.inkMuted },
  warn: { color: color.danger },
  group: { gap: 8 },
  card: {
    alignItems: "center",
    backgroundColor: color.surface,
    borderColor: color.border,
    borderRadius: radius.button,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  icon: { alignItems: "center", borderRadius: radius.thumb, height: 32, justifyContent: "center", width: 32 },
  name: { color: color.ink, fontWeight: typeRole.emphasis },
  gold: { borderRadius: radius.thumb, paddingHorizontal: 6, paddingVertical: 2 },
  goldText: { fontSize: 11, fontWeight: typeRole.emphasis },
  spacer: { flex: 1 },
  actions: { gap: 12, paddingVertical: 16 },
});
