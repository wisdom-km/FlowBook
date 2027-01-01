import { useState } from "react";
import { Alert, Text, View } from "react-native";
import type { TestDataService } from "../../composition/appGraph";
import { PrimaryButton, SecondaryButton } from "../components/FlowButtons";
import { useAppTheme } from "../tokens/ThemeContext";
import type { WorkspaceKind } from "../tokens/tokens";

const TEST_SIZES = [100, 1000, 5000, 10000] as const;

export interface TestSpaceActions {
  readonly mode: "main" | "test";
  readonly liveTest?: boolean;
  readonly enterLive?: () => void;
  readonly enter: () => void;
  readonly exit: () => void;
  readonly afterReset: (cleanupPending: boolean) => void;
  readonly service?: TestDataService;
}

export function TestSpacePanel(props: {
  readonly actions: TestSpaceActions;
  readonly workspaceId: string | undefined;
  readonly kind: WorkspaceKind;
  readonly onChange: () => void;
}) {
  const theme = useAppTheme();
  const service = props.actions.service;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const run = (action: () => void) => {
    if (busy) return;
    setBusy(true);
    // Leave one frame for the pending indicator before the SQLite transaction.
    setTimeout(() => {
      try { action(); }
      catch { setMessage("测试操作没有完成，请重新打开测试空间再试。"); }
      finally { setBusy(false); }
    }, 40);
  };
  if (!service) {
    return <View style={{ gap: 8 }}>
      <Text style={{ color: theme.ink }}>默认离线，使用独立测试账本和本机模拟回复。</Text>
      <SecondaryButton kind={props.kind} label="进入隔离测试空间" onPress={props.actions.enter} />
      {props.actions.enterLive && <SecondaryButton kind={props.kind} label="用真实 Kimi 进入测试空间" onPress={() =>
        Alert.alert("仅本次联网测试", "使用已保存的方舟 Kimi K3.2 Flash 流式 JSON 配置。测试消息及必要的脱敏上下文会发送给模型并消耗额度。请只用虚构数据。退出后恢复离线。", [
          { text: "取消", style: "cancel" }, { text: "进入联网测试", onPress: props.actions.enterLive },
        ])} />}
    </View>;
  }
  const batches = service.listBatches().filter(batch => batch.workspaceId === props.workspaceId);
  return <View style={{ gap: 8 }}>
    <Text style={{ color: theme.ink }}>{props.actions.liveTest ? "Kimi 联网测试 · 消耗模型额度" : "离线测试 · 本机模拟"}。测试账本独立保存。</Text>
    <SecondaryButton kind={props.kind} label="返回正式空间" onPress={props.actions.exit} />
    <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>{busy ? "正在处理测试数据…" : message}</Text>
    <Text style={{ color: theme.ink }}>向当前测试账本导入合成收支</Text>
    {TEST_SIZES.map(size => <SecondaryButton key={size} kind={props.kind} label={`生成 ${size} 笔`}
      disabled={busy || !props.workspaceId} onPress={() => run(() => {
        if (!props.workspaceId) return;
        const result = service.generate(props.workspaceId, size);
        setMessage(result.ok ? `已导入 ${result.entries} 笔合成收支。` : result.message);
        if (result.ok) props.onChange();
      })} />)}
    {batches.length > 0 && <Text style={{ color: theme.ink }}>当前账本的合成导入批次</Text>}
    {batches.map(batch => <SecondaryButton key={batch.id} kind={props.kind} disabled={busy}
      label={`预览撤销 ${batch.entries} 笔 · ${batch.createdAt.slice(0, 16).replace("T", " ")} · ${batch.id.slice(-8)}`}
      onPress={() => run(() => {
        const preview = service.previewUndo(batch.id);
        if (!preview.ok) { setMessage(preview.message); return; }
        Alert.alert("确认撤销测试导入", `目标为当前测试账本。此次只撤销这批的 ${preview.entries} 笔流水。`, [
          { text: "取消", style: "cancel" },
          { text: "撤销本批", style: "destructive", onPress: () => run(() => {
            const result = service.confirmUndo(preview.token);
            setMessage(result.ok ? `已撤销 ${preview.entries} 笔测试流水。` : result.message);
            if (result.ok) props.onChange();
          }) },
        ]);
      })} />)}
    <PrimaryButton kind={props.kind} label="预览重置测试业务数据" disabled={busy} onPress={() => {
      const preview = service.previewReset();
      Alert.alert("仅重置测试空间", `全部测试账本：流水 ${preview.entries} 笔、附件 ${preview.attachments} 件、提醒 ${preview.reminders} 条、导入 ${preview.batches} 批，以及测试草稿和会话。保留账户配置和期初余额。`, [
        { text: "取消", style: "cancel" },
        { text: "确认重置测试空间", style: "destructive", onPress: () => run(() => {
          const result = service.confirmReset(preview.token);
          if (!result.ok) { setMessage(result.message); return; }
          props.actions.afterReset(result.cleanupPending);
        }) },
      ]);
    }} />
  </View>;
}
