import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LogLine,
  REASON,
  domainError,
  err,
  formatMinor,
  ok,
  type ActorContext,
  type AiGatewayPort,
  type AppLogger,
  type DomainError,
  type LogFields,
  type RecurringRule,
  type Result,
  type StreamChatRequest,
} from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import type { AccountDraft } from "../src/adapters/sqlite/sqliteCatalog";
import { gatewayOrNull } from "../src/composition/aiAvailability";
import { createAppController, type AppController } from "../src/composition/appController";
import { createIdGenerator } from "../src/composition/idGenerator";
import type { InvoiceConfirmInput } from "../src/composition/invoicePost";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { OFFLINE_AI_MESSAGE, buildCalendarModel, type CalendarScreenModel } from "../src/ui/model/core5Models";
import { MIN_TOUCH_TARGET, color, fontFamilyFor, radius, typeRole } from "../src/ui/tokens/tokens";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const DAY = "2026-12-10";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

const DESIGN_HEX = [
  "#F5F6F8", "#FFFFFF", "#E5E7EB", "#111827", "#4B5563", "#9CA3AF",
  "#0F766E", "#E6F4F1", "#0B524C", "#1E3A8A", "#E8EEFA", "#FEF3C7",
  "#B45309", "#C43C2D", "#FCEAE7", "#C66A12", "#FDF1E2", "#1D4ED8",
  "#E8F1FC", "#2E7D32", "#E9F4EA",
] as const;

function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) {
    throw new Error(result.error.reasonCode);
  }
  return result.value;
}

function logger(): AppLogger {
  const write = (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      LogLine.format({ timestamp: NOW, level, event, requestId, module, fields });
    };
  return { info: write("INFO"), warn: write("WARN"), error: write("ERROR") };
}

function account(input: Pick<AccountDraft, "id" | "workspaceId" | "name" | "groupKind" | "includeInNetWorth" | "openingBalanceMinor"> & Partial<AccountDraft>): AccountDraft {
  return {
    currency: "CNY",
    openingRateE6: 1_000_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    subtype: null,
    bankPresetCode: null,
    cardLast4: null,
    creditLimitMinor: null,
    ...input,
  };
}

function rule(input: Pick<RecurringRule, "id" | "workspaceId" | "name" | "ruleKind" | "accountId" | "nextRunDate"> & Partial<RecurringRule>): RecurringRule {
  return {
    mode: "auto_post",
    billingCycle: "monthly",
    intervalDays: null,
    currency: "CNY",
    amountMinor: 1_000,
    autoRenew: true,
    trialEndDate: null,
    toCancel: false,
    remindDaysBefore: 3,
    status: "active",
    lastActualAmountMinor: null,
    ...input,
  };
}

function openBooks(gateway: AiGatewayPort | null = null, entryId?: () => string): { store: SqliteLedgerStore; actor: ActorContext; controller: AppController } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-4a-"));
  const store = openSqliteLedgerStore(openNodeSqlExecutor(path.join(dir, "ledger.db")));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p", "ws-c"] };
  const stamp = "2026-12-01T00:00:00.000Z";
  must(store.createWorkspace(actor, {
    id: "ws-p", type: "personal", name: "个人", baseCurrency: "CNY", themeKey: null, defaultAccountId: null, createdAt: stamp, archivedAt: null,
  }));
  must(store.createWorkspace(actor, {
    id: "ws-c", type: "company", name: "公司", baseCurrency: "CNY", themeKey: null, defaultAccountId: null, createdAt: stamp, archivedAt: null,
  }));
  must(store.createAccount(actor, account({
    id: "cash", workspaceId: "ws-p", name: "现金户", groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 20_000, dueDay: 12, bankPresetCode: "cmb", cardLast4: "1234",
  })));
  must(store.createAccount(actor, account({
    id: "spend", workspaceId: "ws-p", name: "支出", groupKind: "liquid", includeInNetWorth: false, openingBalanceMinor: 0,
  })));
  must(store.createAccount(actor, account({
    id: "co-cash", workspaceId: "ws-c", name: "公司现金", groupKind: "liquid", includeInNetWorth: true, openingBalanceMinor: 0,
  })));
  must(store.saveRecurringRule(actor, rule({ id: "sub-info", workspaceId: "ws-p", name: "订阅", ruleKind: "subscription", accountId: "cash", nextRunDate: "2026-12-20" })));
  must(store.saveRecurringRule(actor, rule({ id: "sub-past", workspaceId: "ws-p", name: "停订", ruleKind: "subscription", accountId: "cash", nextRunDate: "2026-12-05", toCancel: true })));
  must(store.saveRecurringRule(actor, rule({ id: "bill-1", workspaceId: "ws-c", name: "固定账单", ruleKind: "bill", accountId: "co-cash", nextRunDate: "2026-12-18" })));
  let request = 0;
  let entry = 0;
  const controller = createAppController({
    store,
    logger: logger(),
    gateway,
    fx: null,
    chat: createChatWorkspaceStore(),
    actor,
    now: () => NOW,
    requestId: () => `req-${request += 1}`,
    entryId: entryId ?? (() => `ent-${(entry += 1)}`),
  });
  return { store, actor, controller };
}

function board(controller: AppController): CalendarScreenModel {
  const model = controller.calendar();
  if (!model.ok) {
    throw new Error(model.message);
  }
  return model;
}

function marked(controller: AppController, date: string) {
  const cell = board(controller).cells.find((item) => item.date === date);
  if (cell === undefined) {
    throw new Error(date);
  }
  return cell;
}

function invoice(overrides: Partial<InvoiceConfirmInput>): InvoiceConfirmInput {
  return {
    description: "发票",
    txDate: DAY,
    paymentAccountId: "cash",
    categoryAccountId: "spend",
    amountMinor: 113,
    netMinor: 100,
    taxMinor: 13,
    grossMinor: 113,
    linkPersonalAdvance: false,
    ...overrides,
  };
}

afterEach(() => {
  for (const item of opened.splice(0)) {
    item.store.close();
    rmSync(item.dir, { recursive: true, force: true });
  }
});

describe("phase 4a core 5 contract", () => {
  it("matches DESIGN.md colors, radii, and the 44 point target", () => {
    const source = readFileSync(path.join(HERE, "../src/ui/tokens/tokens.ts"), "utf8");
    const found = source.match(/#[0-9A-Fa-f]{3,8}\b/g) ?? [];
    expect(found).toEqual([...DESIGN_HEX]);
    expect(Object.values(color)).toEqual([...DESIGN_HEX]);
    expect(radius).toEqual({ card: 16, bubble: 16, thumb: 12, calendarDay: 12, sheetTop: 24, button: 14, pill: 999 });
    expect(MIN_TOUCH_TARGET).toBe(44);
    expect(typeRole.emphasis).toBe("700");
    expect(source.includes("600")).toBe(false);
    expect(fontFamilyFor("system_inter")).toBe("Inter");
    expect(fontFamilyFor("noto_sans_sc")).toBeUndefined();
    const grid = readFileSync(path.join(HERE, "../src/ui/components/CalendarGrid.tsx"), "utf8");
    expect(grid.includes("radius.calendarDay")).toBe(true);
    expect(grid.includes("radius.pill")).toBe(false);
  });

  it("requires an explicit confirm and keeps drafts isolated by workspace", () => {
    const { controller } = openBooks();
    controller.setDraft("个人草稿");
    controller.replacePending([{ title: "待确认", amountMinor: 100, workspaceType: "personal" }]);
    expect(controller.setCalendarFilter("subscription")).toBe(true);
    expect(controller.setCalendarFilter("ar_ap")).toBe(false);
    expect(controller.calendarFilter()).toBe("subscription");
    const asked = controller.requestSwitch("ws-c");
    expect(asked.ok).toBe(true);
    expect(controller.currentWorkspace()?.id).toBe("ws-p");
    expect(controller.confirmSwitch().ok).toBe(true);
    expect(controller.currentWorkspace()?.id).toBe("ws-c");
    expect(controller.draft()).toBe("");
    expect(controller.pendingCount()).toBe(0);
    expect(controller.calendarFilter()).toBe("all");
    expect(controller.setCalendarFilter("subscription")).toBe(false);
    expect(controller.setCalendarFilter("ar_ap")).toBe(true);
    controller.setDraft("公司草稿");
    expect(controller.confirmSwitch().ok).toBe(false);
    expect(controller.requestSwitch("ws-p").ok).toBe(true);
    expect(controller.confirmSwitch().ok).toBe(true);
    expect(controller.draft()).toBe("个人草稿");
    expect(controller.pendingCount()).toBe(1);
    expect(controller.calendarFilter()).toBe("subscription");
  });

  it("masks every amount label and restores formatMinor", async () => {
    const { controller } = openBooks();
    const visible = await controller.assets();
    if (!visible.ok) {
      throw new Error(visible.message);
    }
    expect(visible.netWorthLabel).toBe(formatMinor(20_000, "CNY"));
    expect(marked(controller, "2026-12-20").items[0]?.amountLabel).toBe("10.00 CNY");
    controller.setPrivacyHidden(true);
    const hidden = await controller.assets();
    if (!hidden.ok) {
      throw new Error(hidden.message);
    }
    expect(hidden.labels.every((label) => label === "****")).toBe(true);
    expect(marked(controller, "2026-12-20").items[0]?.amountLabel).toBe("****");
    controller.setPrivacyHidden(false);
    const restored = await controller.assets();
    if (!restored.ok) {
      throw new Error(restored.message);
    }
    expect(restored.netWorthLabel).toBe(formatMinor(restored.netWorthMinor, restored.currency));
    expect(marked(controller, "2026-12-20").items[0]?.amountLabel).toBe("10.00 CNY");
  });

  it("maps the three calendar filters onto 12px cells", () => {
    const { controller } = openBooks();
    const month = board(controller);
    expect(month.cells).toHaveLength(35);
    expect(month.cells.every((cell) => cell.cornerRadius === 12)).toBe(true);
    expect(month.cells.find((cell) => cell.isToday)?.date).toBe(DAY);
    expect(marked(controller, "2026-12-20").tone).toBe("info");
    expect(marked(controller, "2026-12-12").tone).toBe("warning");
    expect(marked(controller, "2026-12-05").tone).toBe("danger");
    expect(month.filters.map((item) => item.label)).toEqual(["全部", "仅看订阅", "仅看还款/借贷"]);
    expect(controller.setCalendarFilter("subscription")).toBe(true);
    expect(marked(controller, "2026-12-20").marked).toBe(true);
    expect(marked(controller, "2026-12-05").marked).toBe(true);
    expect(marked(controller, "2026-12-12").marked).toBe(false);
    expect(controller.setCalendarFilter("debt_and_card")).toBe(true);
    expect(marked(controller, "2026-12-12").marked).toBe(true);
    expect(marked(controller, "2026-12-20").marked).toBe(false);
    expect(controller.requestSwitch("ws-c").ok).toBe(true);
    expect(controller.confirmSwitch().ok).toBe(true);
    expect(board(controller).filters.map((item) => item.label)).toEqual(["全部", "订阅与固定", "应收应付"]);
    expect(marked(controller, "2026-12-18").marked).toBe(true);
    expect(controller.setCalendarFilter("subscription_and_fixed")).toBe(true);
    expect(marked(controller, "2026-12-18").marked).toBe(true);
    expect(controller.setCalendarFilter("ar_ap")).toBe(true);
    expect(marked(controller, "2026-12-18").marked).toBe(false);
  });

  it("blocks a tax mismatch and refreshes assets after a matching post", async () => {
    const { store, actor, controller } = openBooks();
    const before = must(store.listEntries(actor, "ws-p")).length;
    const blocked = controller.confirmInvoice(invoice({ amountMinor: 120, netMinor: 100, taxMinor: 10, grossMinor: 120 }));
    expect(blocked.posted).toBe(false);
    expect(blocked.reasonCode).toBe("invoice_totals_mismatch");
    expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(before);
    const unchanged = await controller.assets();
    if (!unchanged.ok) {
      throw new Error(unchanged.message);
    }
    expect(unchanged.netWorthMinor).toBe(20_000);
    const posted = controller.confirmInvoice(invoice({}));
    expect(posted.posted).toBe(true);
    expect(posted.netWorthMinor).toBe(19_887);
    const next = await controller.assets();
    if (!next.ok) {
      throw new Error(next.message);
    }
    expect(next.netWorthMinor).toBe(19_887);
    expect(next.liquidMinor).toBe(19_887);
    expect(next.valuationMinor).toBe(0);
    expect(next.receivableMinor).toBe(0);
    expect(next.liabilityMinor).toBe(0);
  });

  it("starts without an AI key, posts manually, and degrades the chat", async () => {
    expect(gatewayOrNull(null, () => {
      throw new Error("no");
    })).toBeNull();
    const { controller } = openBooks(null);
    expect(controller.aiAvailable()).toBe(false);
    const offline = await controller.sendMessage("记一笔午饭");
    expect("text" in offline && offline.text).toBe(OFFLINE_AI_MESSAGE);
    const quick = await controller.sendMessage("好");
    expect("text" in quick && quick.text).toBe("收到。");
    const posted = controller.postManual({ amountMinor: 50, description: "午饭", txDate: DAY });
    expect(posted.posted).toBe(true);
    expect(posted.netWorthMinor).toBe(19_950);
    controller.beginProgrammaticScroll();
    controller.noteScroll();
    expect(controller.dismissKeyboard()).toBe(false);
    controller.endProgrammaticScroll();
    controller.beginUserDrag();
    controller.noteScroll();
    expect(controller.dismissKeyboard()).toBe(true);
    controller.clearDismissKeyboard();
    expect(controller.dismissKeyboard()).toBe(false);
  });

  it("forwards stream deltas through the controller", async () => {
    let deltas = 0;
    const gateway: AiGatewayPort = {
      async streamChat(request: StreamChatRequest) {
        request.onDelta?.({ text: "流", reasoningChars: 0, outChars: 1 });
        deltas += 1;
        return ok({
          text: JSON.stringify({
            say: "已记下",
            draftCards: [{ title: "发票", amountMinor: 113, workspaceType: "personal", currency: "CNY", direction: "expense", txDate: "2026-12-10" }],
          }),
          finishReason: "stop",
          reasoningChars: 0,
          outChars: 3,
          inChars: 1,
          durationMs: 1,
          httpStatus: 200,
          model: "fixture",
          gear: request.gear,
          truncated: false,
        });
      },
      async extractVision() {
        return err(domainError(REASON.visionRejected, "不用"));
      },
      async testModelConnection() {
        return err(domainError(REASON.gatewayFailed, "network"));
      },
    };
    const { store, actor, controller } = openBooks(gateway);
    const sent = await controller.sendMessage("请记一笔", (delta) => {
      expect(delta.text).toBe("流");
    });
    expect(deltas).toBeGreaterThan(0);
    expect("text" in sent && sent.text).toBe("已记下");
    expect(controller.homeStrip().confirmCount).toBe(1);
    const cardId = controller.messages().find((item) => item.role === "assistant")?.cards[0]?.id ?? "";
    expect(cardId.length).toBeGreaterThan(0);
    const posted = controller.confirmInvoice(invoice({ cardId }));
    expect(posted.posted).toBe(true);
    expect(controller.homeStrip().confirmCount).toBe(0);
    expect(controller.suggestion(cardId)).toBeNull();
    const again = controller.confirmInvoice(invoice({ cardId }));
    expect(again.posted).toBe(false);
    expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(1);
  });

  it("sizes a six-week month at 42 cells and December at 35", () => {
    const grid = (month: number) => buildCalendarModel({
      board: { year: 2026, month, cells: {} }, type: "personal", filter: "all",
      today: "2026-08-01", selectedDate: "2026-08-01", hidden: false, currency: "CNY",
    });
    const august = grid(8);
    expect(august.cells).toHaveLength(42);
    expect(august.cells.find((cell) => cell.date === "2026-08-31")?.inMonth).toBe(true);
    expect(grid(12).cells).toHaveLength(35);
  });

  it("keeps entry ids unique inside one millisecond and posts both advance books", () => {
    const now = () => 1_766_500_000_000;
    const nextId = createIdGenerator("ent", now);
    const made = [nextId(), nextId(), nextId()];
    expect(new Set(made).size).toBe(3);
    const { store, actor, controller } = openBooks(null, nextId);
    must(store.createAccount(actor, account({ id: "recv", workspaceId: "ws-p", name: "应收", groupKind: "receivable", includeInNetWorth: true, openingBalanceMinor: 0 })));
    must(store.createAccount(actor, account({ id: "co-spend", workspaceId: "ws-c", name: "公司支出", groupKind: "liquid", includeInNetWorth: false, openingBalanceMinor: 0 })));
    must(store.createAccount(actor, account({ id: "co-pay", workspaceId: "ws-c", name: "应付", groupKind: "liability", includeInNetWorth: true, openingBalanceMinor: 0 })));
    expect(controller.requestSwitch("ws-c").ok).toBe(true);
    expect(controller.confirmSwitch().ok).toBe(true);
    expect(controller.confirmInvoice(invoice({
      cardId: "expired-old", paymentAccountId: "co-cash", categoryAccountId: "co-spend",
      linkPersonalAdvance: true,
    })).posted).toBe(false);
    const posted = controller.confirmInvoice(invoice({
      paymentAccountId: "co-cash",
      categoryAccountId: "co-spend",
      linkPersonalAdvance: true,
    }));
    expect(posted.posted).toBe(true);
    const personal = must(store.listEntries(actor, "ws-p"));
    const company = must(store.listEntries(actor, "ws-c"));
    expect(personal).toHaveLength(1);
    expect(company).toHaveLength(1);
    expect(personal[0]?.id).not.toBe(company[0]?.id);
  });
});
