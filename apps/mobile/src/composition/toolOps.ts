import {
  REASON,
  buildMonthBoard,
  commitBillImport,
  domainError,
  err,
  exportCalendar,
  ok,
  planPdfPageSelection,
  previewBillImport,
  type CalendarItem,
  type SnapshotPort,
  type WorkspaceType,
} from "@flowbook/core";
import { XlsxBillReader } from "../adapters/import/xlsxBillReader";
import { joinPath } from "../adapters/storage/pathJoin";
import type { ScreenFailure } from "../ui/model/core5Models";
import type {
  BillImportView,
  CalendarExportView,
  DoneView,
  DraftSeed,
  PdfPlanView,
  PendingDraftView,
} from "../ui/model/utilityModels";
import { queryReminders } from "../adapters/sqlite/localReminders";
import { calendarQuery, commandOf, financeDay, shiftMonth } from "./controllerSupport";
import { notPosted, type PostOutcome } from "./invoicePost";
import { accountNamed } from "./onboardingOps";
import type { UtilityHost } from "./utilityHost";

export interface ImportRequest {
  readonly csvText?: string;
  readonly xlsxBytes?: Uint8Array;
  readonly fundingAccountId: string;
}

export interface StagedFiles {
  importBytes: Uint8Array | null;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

export function planPdfPages(host: UtilityHost, totalPages: number, requestedPages?: readonly number[], relPath?: string): PdfPlanView | ScreenFailure {
  const planned = planPdfPageSelection(totalPages, requestedPages, relPath);
  if (!planned.ok) {
    return fail(host.deps.requestId(), planned.error.message);
  }
  const plan = planned.value;
  const message = plan.needsUserSelection
    ? "超过 5 页请勾选，最多 5 页。建议首页和末页。原 PDF 完整保留归档。"
    : "原 PDF 完整保留归档。";
  return { ok: true, ...plan, message };
}

export function stageDraftCards(host: UtilityHost, cards: readonly DraftSeed[]): DoneView | ScreenFailure {
  const workspace = host.current();
  const requestId = host.deps.requestId();
  if (workspace === null) {
    return fail(requestId, "还没有账本。");
  }
  const pending = [...host.deps.chat.getState().book(workspace.id).pendingCards];
  for (const card of cards) {
    host.suggestions.set(card.id, {
      description: card.title,
      txDate: financeDay(host.deps.now(), workspace.type),
      paymentAccountId: card.paymentAccountId,
      categoryAccountId: card.categoryAccountId,
      amountMinor: card.amountMinor,
      netMinor: card.amountMinor,
      taxMinor: 0,
      grossMinor: card.amountMinor,
      linkPersonalAdvance: false,
      cardId: card.id,
    });
    pending.push({ id: card.id, title: card.title, amountMinor: card.amountMinor, workspaceType: card.workspaceType });
  }
  host.deps.chat.getState().setPendingCards(workspace.id, pending);
  return { ok: true, requestId, message: "已放入待确认。" };
}

export function pendingDrafts(host: UtilityHost): readonly PendingDraftView[] {
  const workspace = host.current();
  if (workspace === null) {
    return [];
  }
  const views: PendingDraftView[] = [];
  for (const card of host.deps.chat.getState().book(workspace.id).pendingCards) {
    if (card.id === undefined) {
      continue;
    }
    views.push({
      id: card.id,
      title: card.title,
      amountMinor: card.amountMinor ?? 0,
      workspaceType: card.workspaceType,
      crossBook: card.workspaceType !== null && card.workspaceType !== workspace.type,
      paymentAccountId: host.suggestions.get(card.id)?.paymentAccountId ?? "",
    });
  }
  return views;
}

export function confirmBatchCards(
  host: UtilityHost,
  cardIds: readonly string[],
  overrides?: { readonly fillMissingPaymentOnly?: boolean; readonly paymentAccountId?: string; readonly categoryAccountId?: string },
): PostOutcome {
  const requestId = host.deps.requestId();
  const workspace = host.current();
  if (workspace === null) {
    return notPosted(requestId, "not_found", "还没有账本。");
  }
  if (cardIds.length === 0) {
    return notPosted(requestId, "rejected", "请先勾选要入账的草稿。");
  }
  if (new Set(cardIds).size !== cardIds.length) {
    return notPosted(requestId, "duplicate_card", "含重复草稿，本批未执行。");
  }
  const pending = new Set(host.deps.chat.getState().book(workspace.id).pendingCards.map((card) => card.id));
  const prepared = [];
  for (const id of cardIds) {
    if (host.confirmed.has(id)) {
      return notPosted(requestId, "already_confirmed", "这张确认卡已经入账，不能再记一次。");
    }
    const suggestion = host.suggestions.get(id);
    if (!pending.has(id) || suggestion === undefined) {
      return notPosted(requestId, "not_found", "找不到这张待确认草稿。");
    }
    if (suggestion.paymentCurrency) return notPosted(requestId, "settlement_single_card", "跨币种草稿请打开卡片，核对实扣与本位币后单独确认。");
    const retainAccount = (suggestion.accountRequired || overrides?.fillMissingPaymentOnly) && suggestion.paymentAccountId;
    const paymentAccountId = retainAccount ? suggestion.paymentAccountId : overrides?.paymentAccountId ?? suggestion.paymentAccountId;
    const categoryAccountId = categoryForBatch(host, workspace.id, suggestion.categoryAccountId, overrides?.categoryAccountId, suggestion.direction);
    if (paymentAccountId.length === 0 || categoryAccountId.length === 0) {
      return notPosted(requestId, "rejected", "请先选择支付账户和分类账户。");
    }
    prepared.push({ ...suggestion, cardId: id, paymentAccountId, categoryAccountId });
  }
  let last = notPosted(requestId, "rejected", "没有入账。");
  for (const [index, input] of prepared.entries()) {
    last = host.confirmCard(input);
    if (!last.posted) {
      return { ...last, batchProgress: { succeeded: index, failed: 1, notRun: prepared.length - index - 1 }, message: `成功 ${index} 笔，失败 1 笔，未执行 ${prepared.length - index - 1} 笔。第 ${index + 1} 笔：${last.message}` };
    }
  }
  return { ...last, message: `已批量入账 ${prepared.length} 笔` };
}

export function transferCardToWorkspace(host: UtilityHost, cardId: string, targetType: WorkspaceType): DoneView | ScreenFailure {
  const requestId = host.deps.requestId();
  const workspace = host.current();
  if (workspace === null) {
    return fail(requestId, "还没有账本。");
  }
  const pending = host.deps.chat.getState().book(workspace.id).pendingCards;
  const card = pending.find((item) => item.id === cardId);
  const target = host.workspaces().find((item) => item.type === targetType && item.id !== workspace.id);
  if (card === undefined || target === undefined) {
    return fail(requestId, card === undefined ? "找不到这张待确认草稿。" : "没有可转交的另一类账本。");
  }
  const original = host.suggestions.get(cardId);
  if (!original || host.confirmed.has(cardId) || (original.workspaceId && original.workspaceId !== workspace.id) ||
      target.archivedAt !== null || !host.deps.actor.authorizedWorkspaceIds.includes(target.id) ||
      host.deps.chat.getState().book(target.id).pendingCards.some((item) => item.id === cardId)) {
    return fail(requestId, "无法转交，请核对草稿及账本权限。");
  }
  host.forgetCard(workspace.id, cardId);
  host.suggestions.set(cardId, { ...original, workspaceId: target.id, paymentAccountId: "", categoryAccountId: "", linkPersonalAdvance: false });
  const dest = host.deps.chat.getState().book(target.id).pendingCards;
  host.deps.chat.getState().setPendingCards(target.id, [...dest, { ...card, workspaceType: target.type }]);
  return { ok: true, requestId, message: "已转到另一账本的待确认队列，没有切换当前账本。" };
}

function categoryForBatch(host: UtilityHost, workspaceId: string, suggested: string, override: string | undefined, direction?: "income" | "expense"): string {
  if (override !== undefined) {
    return override;
  }
  if (suggested !== "") {
    return suggested;
  }
  const listed = host.deps.store.listAccounts(host.deps.actor, workspaceId);
  if (!listed.ok) {
    return "";
  }
  const open = listed.value.filter((item) => item.archivedAt === null && !item.includeInNetWorth);
  return open.find((item) => item.name === (direction === "income" ? "日常收入" : "日常支出"))?.id ?? (direction === "income" ? "" : open[0]?.id ?? "");
}

export function exportCalendarRange(host: UtilityHost, months: 1 | 3, channel: "ics" | "gemini_prompt"): CalendarExportView | ScreenFailure {
  const workspace = host.current();
  const requestId = host.deps.requestId();
  if (workspace === null) {
    return fail(requestId, "还没有账本。");
  }
  if (months !== 1 && months !== 3) {
    return fail(requestId, "只能导出本月或未来 3 个月。");
  }
  const today = financeDay(host.deps.now(), workspace.type);
  const start = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
  const filter = "all";
  const items: CalendarItem[] = [];
  for (let index = 0; index < months; index += 1) {
    const month = shiftMonth(start.year, start.month, index);
    const query = calendarQuery(host.deps.store, host.deps.actor, workspace, { ...month, filter }, today);
    if (!query.ok) {
      return fail(requestId, query.error.message);
    }
    const board = buildMonthBoard(query.value);
    if (!board.ok) {
      return fail(requestId, board.error.message);
    }
    for (const cell of Object.values(board.value.cells)) {
      for (const item of cell.items) {
        items.push({ ...item, singleOccurrence: true, id: item.kind === "card_due" ? item.id + ":" + item.date : item.id });
      }
    }
    const db = host.database();
    if (db && workspace.type === "personal") {
      try {
        const key = month.year + "-" + String(month.month).padStart(2, "0");
        for (const row of queryReminders(db, workspace.id, key)) {
          if (row.state === "dismissed") continue;
          items.push({ id: "reminder:" + row.id, date: row.date, localTime: row.time, singleOccurrence: true,
            tone: "info", family: "reminder", kind: "reminder", title: row.title, amountMinor: null,
            currency: null, cycle: null, intervalDays: null, remindDaysBefore: 0, accountId: null });
        }
      } catch { return fail(requestId, "读取本机提醒失败，请稍后重试。"); }
    }
  }
  const exported = exportCalendar({ requestId, logger: host.deps.logger }, items, channel);
  if (!exported.ok) {
    return fail(requestId, exported.error.message);
  }
  return { ok: true, channel, text: exported.value.text, itemCount: exported.value.itemCount, requestId };
}

function previewSnapshots(): SnapshotPort {
  return {
    createSnapshot() {
      return err(domainError(REASON.snapshotFailed, "预览不能做导入前快照。"));
    },
  };
}

function fileSnapshots(
  host: UtilityHost,
  device: NonNullable<UtilityHost["deps"]["device"]>,
  hold: { path: string | null },
): SnapshotPort {
  return {
    createSnapshot() {
      const db = host.database();
      if (db === null) {
        return err(domainError(REASON.snapshotFailed, "没有数据库，不能做导入前快照。"));
      }
      try {
        db.execSync("PRAGMA wal_checkpoint(TRUNCATE);");
        const fileBytes = device.fs.readBytes(device.dbPath);
        if (fileBytes === null || fileBytes.byteLength < 16) {
          return err(domainError(REASON.snapshotFailed, "导入前快照失败，已中止，没有写入分录。"));
        }
        const stamp = host.deps.now().replaceAll(":", "").replaceAll("-", "").replaceAll(".", "");
        const file = joinPath(device.filesRoot, `snapshots/before-import-${stamp}.db`);
        device.fs.mkdir(joinPath(device.filesRoot, "snapshots"));
        device.fs.writeBytes(file, fileBytes);
        hold.path = file;
        return ok(file);
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        return err(domainError(REASON.snapshotFailed, name));
      }
    },
  };
}

function present(preview: { added: number; transfer: number; skipped: number; lines: readonly { title: string; status: string; entryKind: "standard" | "transfer" }[] }, requestId: string, snapshotPath: string | null): BillImportView {
  return {
    ok: true,
    added: preview.added,
    transfer: preview.transfer,
    skipped: preview.skipped,
    requestId,
    snapshotPath,
    rows: preview.lines.map((line) => ({
      title: line.title.length > 0 ? line.title : "账单",
      kind: line.entryKind,
      badge: line.status === "skipped" ? "跳过" : line.entryKind === "transfer" ? "内部转账" : "新增",
    })),
  };
}

function importBody(host: UtilityHost, input: ImportRequest, commit: boolean, staged: StagedFiles): BillImportView | ScreenFailure {
  const workspace = host.current();
  const requestId = host.deps.requestId();
  const device = host.deps.device;
  if (workspace === null || device === undefined) {
    return fail(requestId, "还没有账本。");
  }
  if (device.testOnly) return fail(requestId, "测试空间请从设置生成合成账单。");
  const expenseAccountId = accountNamed(host.deps.store, host.deps.actor, workspace.id, "日常支出");
  const incomeAccountId = accountNamed(host.deps.store, host.deps.actor, workspace.id, "日常收入");
  const transferAccountId = accountNamed(host.deps.store, host.deps.actor, workspace.id, "校准调整");
  if (expenseAccountId === null || incomeAccountId === null || transferAccountId === null) {
    return fail(requestId, "请先补齐内部收支和校准账户。");
  }
  const bytes = input.xlsxBytes ?? staged.importBytes ?? undefined;
  let rows: string[][] | undefined;
  if (bytes !== undefined) {
    try {
      rows = new XlsxBillReader().readRows(bytes);
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      return fail(requestId, `账单表格没有读出来（${name}）。`);
    }
  }
  if (rows === undefined && (input.csvText === undefined || input.csvText.trim().length === 0)) {
    return fail(requestId, "请粘贴账单，或传入表格字节。");
  }
  const memory = host.deps.store.listMerchantOverrides(host.deps.actor, workspace.id);
  const categories = host.deps.store.listCategories(host.deps.actor, workspace.id);
  if (!memory.ok) {
    return fail(requestId, memory.error.message);
  }
  if (!categories.ok) {
    return fail(requestId, categories.error.message);
  }
  const hold = { path: null as string | null };
  const snapshots = commit ? fileSnapshots(host, device, hold) : previewSnapshots();
  const payload = {
    csvText: input.csvText,
    rows,
    accounts: { workspaceId: workspace.id, fundingAccountId: input.fundingAccountId, expenseAccountId, incomeAccountId, transferAccountId },
    snapshots,
    merchantOverrides: memory.value.map((item) => ({ merchantKey: item.merchantKey, categoryId: item.categoryId })),
    categories: categories.value.map((item) => ({ id: item.id, name: item.name, kind: item.kind })),
  };
  if (!commit) {
    const known = host.deps.store.listEntries(host.deps.actor, workspace.id);
    if (!known.ok) {
      return fail(requestId, known.error.message);
    }
    const fingerprints = known.value.flatMap((entry) => (entry.importFingerprint === null ? [] : [entry.importFingerprint]));
    return present(previewBillImport(payload, fingerprints), requestId, null);
  }
  const written = commitBillImport(host.deps.store, commandOf(host.deps.actor, host.deps.logger, requestId, host.deps.now()), payload);
  if (!written.ok) {
    return fail(requestId, written.error.message);
  }
  return present(written.value, requestId, hold.path);
}

export function previewImport(host: UtilityHost, input: ImportRequest, staged: StagedFiles): BillImportView | ScreenFailure {
  return importBody(host, input, false, staged);
}

export function commitImport(host: UtilityHost, input: ImportRequest, staged: StagedFiles): BillImportView | ScreenFailure {
  return importBody(host, input, true, staged);
}
