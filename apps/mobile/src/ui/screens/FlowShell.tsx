import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { AppController } from "../../composition/appController";
import { FlowTabBar, type FlowTabId } from "../components/FlowTabBar";
import type { AssetsScreenModel, ScreenFailure } from "../model/core5Models";
import { color, typeRole } from "../tokens/tokens";
import { AiConfirmInvoiceScreen } from "./AiConfirmInvoiceScreen";
import { AiHomeScreen } from "./AiHomeScreen";
import { AssetsOverviewScreen } from "./AssetsOverviewScreen";
import { LedgerCalendarScreen } from "./LedgerCalendarScreen";
import { ManualEntrySheet } from "./ManualEntrySheet";
import { WorkspaceSwitchSheet } from "./WorkspaceSwitchSheet";

const PHASE_4B = [
  "06 流水明细",
  "07 账单详情",
  "08 账务·个人",
  "09 账务·公司",
  "10 手动记一笔完整表单",
  "11 批量确认",
  "12 账户详情",
  "13 借贷核销",
  "14 选择银行",
  "15 导出日历抽屉",
  "16 账单导入",
  "17 设置与诊断",
  "18 冷启动引导",
] as const;

interface FlowShellProps {
  readonly controller: AppController;
}

export function FlowShell(props: FlowShellProps) {
  const [tab, setTab] = useState<FlowTabId>("ai");
  const [tick, setTick] = useState(0);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [cardId, setCardId] = useState<string | null>(null);
  const [accountNote, setAccountNote] = useState<string | null>(null);
  const [assets, setAssets] = useState<AssetsScreenModel | ScreenFailure | null>(null);
  const bump = () => setTick((value) => value + 1);
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  useEffect(() => {
    if (tab !== "assets") {
      return;
    }
    let live = true;
    void props.controller.assets().then((value) => {
      if (live) {
        setAssets(value);
      }
    });
    return () => {
      live = false;
    };
  }, [tab, tick, props.controller]);
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.screen}>
      <View style={styles.body}>
        {tab === "ai" ? (
          <AiHomeScreen
            controller={props.controller}
            onOpenSwitch={() => setSwitchOpen(true)}
            onOpenManual={() => setManualOpen(true)}
            onOpenCard={(id) => setCardId(id)}
            onChange={bump}
          />
        ) : null}
        {tab === "ledger" ? <LedgerCalendarScreen controller={props.controller} onChange={bump} /> : null}
        {tab === "books" ? <LaterScreens /> : null}
        {tab === "assets" ? (
          <AssetsOverviewScreen
            controller={props.controller}
            model={assets}
            onChange={bump}
            onOpenAccount={(name) => setAccountNote(`${name}：完整账户详情将在 Phase 4B 接入。`)}
          />
        ) : null}
      </View>
      {accountNote !== null ? <Text style={styles.note}>{accountNote}</Text> : null}
      <FlowTabBar selected={tab} kind={kind} onSelect={setTab} />
      <WorkspaceSwitchSheet
        controller={props.controller}
        visible={switchOpen}
        onClose={() => setSwitchOpen(false)}
        onSwitched={() => {
          setSwitchOpen(false);
          bump();
        }}
      />
      <ManualEntrySheet
        controller={props.controller}
        visible={manualOpen}
        onClose={() => setManualOpen(false)}
        onPosted={() => {
          setManualOpen(false);
          bump();
        }}
      />
      {cardId !== null ? (
        <View style={styles.overlay}>
          <AiConfirmInvoiceScreen
            key={cardId}
            controller={props.controller}
            cardId={cardId}
            onClose={() => setCardId(null)}
            onPosted={() => {
              setCardId(null);
              bump();
            }}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function LaterScreens() {
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.later}>
      <Text style={styles.laterTitle}>账务报表将在 Phase 4B 接入（08–09）</Text>
      {PHASE_4B.map((label) => (
        <Text key={label} style={styles.laterItem}>{`${label} 将在 Phase 4B 接入`}</Text>
      ))}
      <Text style={styles.laterItem}>会计 Excel 与生物识别锁将在 Phase 4C 接入。</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: color.canvas, flex: 1 },
  body: { flex: 1 },
  note: { color: color.inkMuted, paddingHorizontal: 16, paddingVertical: 8 },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: color.canvas },
  later: { padding: 16 },
  laterTitle: { color: color.ink, fontSize: 18, fontWeight: typeRole.emphasis, marginBottom: 12 },
  laterItem: { color: color.inkMuted, marginBottom: 8 },
});
