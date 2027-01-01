import { personalWorkspaceTheme, workspaceShellTheme } from "../tokens/themes";
import type { ReminderEdit, ReminderTarget } from "../../composition/reminders";
import { DueReminder } from "./DueReminder";
import { ReminderEditor } from "./ReminderEditor";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { decideHardwareBack } from "./backNavigation";
import { SidebarDrawer } from "./SidebarDrawer";
import type { AppController } from "../../composition/appController";
import { FlowTabBar, type FlowTabId } from "../components/FlowTabBar";
import type { AssetsScreenModel, ScreenFailure } from "../model/core5Models";
import { ThemeScope, useAppTheme, useResolvedTheme } from "../tokens/ThemeContext";
import { chatSurface } from "../tokens/chatSurface";
import { typeRole } from "../tokens/tokens";
import { AccountDetailScreen } from "./AccountDetailScreen";
import { AiBatchConfirmSheet } from "./AiBatchConfirmSheet";
import { AiConfirmInvoiceScreen } from "./AiConfirmInvoiceScreen";
import { AiHomeScreen } from "./AiHomeScreen";
import { AssetsOverviewScreen } from "./AssetsOverviewScreen";
import { BankAccountPickerScreen } from "./BankAccountPickerScreen";
import { BiometricGate } from "./BiometricGate";
import { BillImportPreviewScreen } from "./BillImportPreviewScreen";
import { CalendarExportSheet } from "./CalendarExportSheet";
import { EntryDetailScreen } from "./EntryDetailScreen";
import { FinanceHubCompanyScreen } from "./FinanceHubCompanyScreen";
import { FinanceHubPersonalScreen } from "./FinanceHubPersonalScreen";
import { LedgerCalendarScreen } from "./LedgerCalendarScreen";
import { LendingAdvanceDetailScreen } from "./LendingAdvanceDetailScreen";
import { ManualEntryFormScreen } from "./ManualEntryFormScreen";
import { OnboardingColdStartScreen } from "./OnboardingColdStartScreen";
import type { TestSpaceActions } from "./TestSpacePanel";
import { SettingsDiagnosticsScreen } from "./SettingsDiagnosticsScreen";
import { WorkspaceSwitchSheet } from "./WorkspaceSwitchSheet";

type Route =
  | { readonly kind: "entry"; readonly entryId: string }
  | { readonly kind: "account"; readonly accountId: string }
  | { readonly kind: "lending"; readonly focus: "loans" | "advances" }
  | { readonly kind: "manual" };

type Overlay = "settings" | "import" | "banks" | "batch" | "company";

interface FlowShellProps {
  readonly reminderTarget?: ReminderTarget | null;
  readonly onReminderOpened?: () => void;
  readonly testSpace?: TestSpaceActions;
  readonly controller: AppController;
}

export function FlowShell(props: FlowShellProps) {
  const [tab, setTab] = useState<FlowTabId>("ai");
  const [tick, setTick] = useState(0);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [cardId, setCardId] = useState<string | null>(null);
  const [reminder, setReminder] = useState<ReminderEdit | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [overlays, setOverlays] = useState<readonly Overlay[]>([]);
  const [accountFormOpen, setAccountFormOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<"bank" | "valuation">("bank");
  const [stack, setStack] = useState<readonly Route[]>([]);
  const [assets, setAssets] = useState<{ key: string; value: AssetsScreenModel | ScreenFailure } | null>(null);
  const [exitArmedAt, setExitArmedAt] = useState<number | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const savedTheme = useResolvedTheme(props.controller, tick);
  const theme = props.controller.currentWorkspace()?.type === "personal" ? personalWorkspaceTheme(savedTheme) : savedTheme;
  const navRef = useRef({ accountFormOpen: false, drawerOpen: false, cardOpen: false, switchOpen: false, calendarOpen: false, overlayDepth: 0, stackDepth: 0, tab, exitArmedAt });
  navRef.current = {
    accountFormOpen: overlays[overlays.length - 1] === "banks" && accountFormOpen,
    drawerOpen,
    cardOpen: cardId !== null || reminder !== null,
    switchOpen,
    calendarOpen,
    overlayDepth: overlays.length,
    stackDepth: stack.length,
    tab,
    exitArmedAt,
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (navRef.current.accountFormOpen) {
        setAccountFormOpen(false);
        return true;
      }
      const decision = decideHardwareBack(navRef.current, Date.now());
      setExitArmedAt(decision.exitArmedAt);
      const effect = decision.effect.type;
      if (effect === "close-drawer") {
        setDrawerOpen(false);
      } else if (effect === "close-card") {
        setCardId(null);
        setReminder(null);
      } else if (effect === "close-switch") {
        setSwitchOpen(false);
      } else if (effect === "close-calendar") {
        setCalendarOpen(false);
      } else if (effect === "pop-overlay") {
        setOverlays((value) => value.slice(0, -1));
      } else if (effect === "pop-stack") {
        setStack((value) => value.slice(0, -1));
      } else if (effect === "show-ai") {
        setTab("ai");
      } else if (effect === "exit-app") {
        BackHandler.exitApp();
      }
      return decision.handled;
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (exitArmedAt === null) {
      return;
    }
    const timer = setTimeout(() => {
      setExitArmedAt((value) => (value === exitArmedAt ? null : value));
    }, 2000);
    return () => clearTimeout(timer);
  }, [exitArmedAt]);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const bump = () => setTick((value) => value + 1);
  const push = (route: Route) => setStack((value) => [...value, route]);
  const pop = () => setStack((value) => value.slice(0, -1));
  const open = (name: Overlay) => setOverlays((value) => [...value, name]);
  const openBanks = (mode: "bank" | "valuation") => {
    setAccountFormOpen(false);
    setPickerMode(mode);
    open("banks");
  };
  const closeOverlay = () => setOverlays((value) => value.slice(0, -1));
  const top = stack[stack.length - 1] ?? null;
  const overlay = overlays[overlays.length - 1] ?? null;
  const workspace = props.controller.currentWorkspace();
  const kind = workspace?.type ?? "personal";
  useEffect(() => {
    if (!props.reminderTarget) return;
    const opened = props.controller.openReminder(props.reminderTarget);
    props.onReminderOpened?.();
    if (!opened) return;
    if (opened.workspaceId !== props.controller.currentWorkspace()?.id) {
      if (!props.controller.requestSwitch(opened.workspaceId).ok || !props.controller.confirmSwitch().ok) return;
    }
    props.controller.setMonth(Number(opened.date.slice(0, 4)), Number(opened.date.slice(5, 7)));
    props.controller.selectDate(opened.date);
    setDrawerOpen(false);
    setSwitchOpen(false);
    setCalendarOpen(false);
    setCardId(null);
    setOverlays([]);
    setStack([]);
    setTab("ledger");
    setReminder(opened);
    setTick(value => value + 1);
  }, [props.reminderTarget, props.controller]);
  const assetKey = `${tab}:${workspace?.id ?? ""}:${tick}:${props.controller.privacyHidden()}`;
  const activeAssetKey = useRef(assetKey);
  activeAssetKey.current = assetKey;
  useEffect(() => {
    if (tab !== "assets") {
      return;
    }
    let live = true;
    const isCurrent = () => live && activeAssetKey.current === assetKey;
    const publish = (value: AssetsScreenModel | ScreenFailure) => {
      if (isCurrent()) setAssets({ key: assetKey, value });
    };
    void props.controller.assets({ isCurrent, publish }).then(publish);
    return () => {
      live = false;
    };
  }, [tab, assetKey, props.controller]);
  if (props.controller.workspaceCount() === 0) {
    return (
      <ThemeScope theme={theme}>
        <BiometricGate controller={props.controller}>
          <SafeAreaView edges={["top", "left", "right", "bottom"]} style={[styles.screen, { backgroundColor: theme.canvas }]}>
            <OnboardingColdStartScreen controller={props.controller} mode="cold" onDone={bump} />
            <ExitHint visible={exitArmedAt !== null} />
          </SafeAreaView>
        </BiometricGate>
      </ThemeScope>
    );
  }
  return (
    <ThemeScope theme={theme}>
    <BiometricGate controller={props.controller}>
    <View style={[styles.screen, { backgroundColor: theme.canvas }]}>
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.screen, { backgroundColor: theme.chrome ?? chatSurface.white }]}>
      <ThemeScope theme={theme.chrome ? theme : workspaceShellTheme(theme)}>
      {kind === "personal" && !reminder && !cardId && !stack.length && !overlays.length && !drawerOpen && !switchOpen &&
        <DueReminder key={workspace?.id} controller={props.controller} tick={tick} open={setReminder} refresh={bump} />}
      <View style={[styles.body, { backgroundColor: chatSurface.canvas }]}>
        {tab === "ai" ? (
          <AiHomeScreen
            controller={props.controller}
            onOpenSwitch={() => setSwitchOpen(true)}
            onOpenManual={() => push({ kind: "manual" })}
            onFinanceDetail={(kind, id) => push(kind === "entry" ? { kind, entryId: id } : { kind, accountId: id })}
            onOpenCard={(id, reminderOnly) => {
              const requested = props.controller.reminderDraft(id);
              if (requested) setReminder(requested);
              else if (!reminderOnly) setCardId(id);
            }}
            onOpenMenu={() => setDrawerOpen(true)}
            onOpenBatch={() => open("batch")}
            onOpenImport={() => open("import")}
            onChange={bump}
          />
        ) : null}
        {tab === "ledger" ? (
          <LedgerCalendarScreen
            controller={props.controller}
            reloadKey={tick}
            onChange={bump}
            onOpenEntry={(entryId) => push({ kind: "entry", entryId })}
            onOpenExport={() => setCalendarOpen(true)}
            onOpenReminder={setReminder}
          />
        ) : null}
        {tab === "books" && kind === "company" ? (
          <FinanceHubCompanyScreen
            controller={props.controller}
            reloadKey={tick}
            onChange={bump}
            onOpenAdvances={() => push({ kind: "lending", focus: "advances" })}
          />
        ) : null}
        {tab === "books" && kind !== "company" ? (
          <FinanceHubPersonalScreen
            controller={props.controller}
            reloadKey={tick}
            onOpenCalendar={() => setCalendarOpen(true)}
            onOpenImport={() => open("import")}
          />
        ) : null}
        {tab === "assets" ? (
          <AssetsOverviewScreen
            controller={props.controller}
            model={assets?.key === assetKey ? assets.value : null}
            onChange={bump}
            onOpenAccount={(accountId) => push({ kind: "account", accountId })}
            onOpenLending={() => push({ kind: "lending", focus: "loans" })}
            onOpenAdd={() => openBanks("bank")}
            onOpenAddValuation={() => openBanks("valuation")}
          />
        ) : null}
      </View>
      {keyboardOpen ? null : <FlowTabBar selected={tab} onSelect={(next) => { if (next !== tab) setAssets(null); setTab(next); }} />}
      </ThemeScope>
      {top !== null ? (
        <SafeAreaView edges={["top", "left", "right", "bottom"]} style={[styles.overlay, { backgroundColor: theme.chrome ?? theme.canvas }]}>
          {top.kind === "manual" ? (
            <ManualEntryFormScreen controller={props.controller} onClose={pop} onPosted={() => { pop(); bump(); }} />
          ) : null}
          {top.kind === "entry" ? (
            <EntryDetailScreen controller={props.controller} entryId={top.entryId} onClose={pop} onChange={bump} />
          ) : null}
          {top.kind === "account" ? (
            <AccountDetailScreen
              controller={props.controller}
              accountId={top.accountId}
              reloadKey={tick}
              onClose={pop}
              onChange={bump}
              onOpenEntry={(entryId) => push({ kind: "entry", entryId })}
            />
          ) : null}
          {top.kind === "lending" ? (
            <LendingAdvanceDetailScreen
              controller={props.controller}
              focus={top.focus}
              reloadKey={tick}
              onClose={pop}
              onChange={bump}
            />
          ) : null}
        </SafeAreaView>
      ) : null}
      <WorkspaceSwitchSheet
        controller={props.controller}
        visible={switchOpen}
        onClose={() => setSwitchOpen(false)}
        onSwitched={() => {
          setSwitchOpen(false);
          bump();
        }}
      />
      {overlay !== null ? (
        <SafeAreaView edges={["top", "left", "right", "bottom"]} style={[styles.overlay, { backgroundColor: theme.chrome ?? theme.canvas }]}>
          {overlay === "settings" ? (
            <SettingsDiagnosticsScreen
              testSpace={props.testSpace}
              controller={props.controller}
              onClose={closeOverlay}
              onChange={bump}
              onOpenImport={() => open("import")}
              onOpenCompany={() => open("company")}
            />
          ) : null}
          {overlay === "import" ? (
            <BillImportPreviewScreen controller={props.controller} onClose={closeOverlay} onImported={bump} />
          ) : null}
          {overlay === "banks" ? (
            <BankAccountPickerScreen controller={props.controller} initialMode={pickerMode} editing={accountFormOpen} onEditing={setAccountFormOpen} onClose={closeOverlay} onSaved={() => { closeOverlay(); bump(); }} />
          ) : null}
          {overlay === "batch" ? (
            <AiBatchConfirmSheet onOpenCard={(id) => { closeOverlay(); setCardId(id); }} controller={props.controller} onClose={closeOverlay} onPosted={() => { closeOverlay(); bump(); }} />
          ) : null}
          {overlay === "company" ? (
            <OnboardingColdStartScreen controller={props.controller} mode="company" onCancel={closeOverlay} onDone={() => { closeOverlay(); bump(); }} />
          ) : null}
        </SafeAreaView>
      ) : null}
      <CalendarExportSheet controller={props.controller} visible={calendarOpen} onClose={() => setCalendarOpen(false)} />
      {reminder && (
        <SafeAreaView edges={["top", "left", "right", "bottom"]} style={[styles.overlay, { backgroundColor: theme.chrome ?? theme.canvas }]}>
          <ReminderEditor controller={props.controller} input={reminder} onSaved={bump} onClose={() => setReminder(null)} />
        </SafeAreaView>
      )}
      {cardId !== null ? (
        <SafeAreaView edges={["top", "left", "right", "bottom"]} style={[styles.overlay, { backgroundColor: theme.chrome ?? theme.canvas }]}>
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
        </SafeAreaView>
      ) : null}
      <ExitHint visible={exitArmedAt !== null} />
    </SafeAreaView>
    <SidebarDrawer
      open={drawerOpen}
      controller={props.controller}
      reloadKey={tick}
      onClose={() => setDrawerOpen(false)}
      onNewChat={() => {
        setDrawerOpen(false);
        setTab("ai");
      }}
      onManual={() => {
        setDrawerOpen(false);
        push({ kind: "manual" });
      }}
      onScan={() => {
        setDrawerOpen(false);
        open("batch");
      }}
      onImport={() => {
        setDrawerOpen(false);
        open("import");
      }}
      onOpenSwitch={() => {
        setDrawerOpen(false);
        setSwitchOpen(true);
      }}
      onOpenSettings={() => {
        setDrawerOpen(false);
        open("settings");
      }}
      onChanged={bump}
    />
    </View>
    </BiometricGate>
    </ThemeScope>
  );
}

function ExitHint(props: { readonly visible: boolean }) {
  const theme = useAppTheme();
  if (!props.visible) return null;
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <View style={[styles.toast, { backgroundColor: theme.ink }]}>
        <Text style={[styles.toastText, { color: theme.card }]}>再滑一次退出流记</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill },
  toastWrap: { alignItems: "center", bottom: 24, left: 0, position: "absolute", right: 0 },
  toast: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  toastText: { fontWeight: typeRole.emphasis },
});
