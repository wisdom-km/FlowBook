import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import {
  expandCompactDayPart, isLocalReminderCategory, isReminderRequest, localDay, parseReminderRequest, reminderTime,
  type LocalReminderCategory, type ReminderFields, type ReminderProposalTarget, type Workspace,
} from "@flowbook/core";
import {
  acknowledgeLocal, firstDueReminder, countReminderTargets, deleteLocalReminder, findReminder, queryReminders, saveLocalReminder, snoozeLocalReminder, type LocalReminder,
} from "../adapters/sqlite/localReminders";
import type { AppControllerDeps } from "./appControllerTypes";
import { hasCurrencyNotation } from "./assistantForeignPayment";
import { bindReminderDrafts } from "./reminderDrafts";
import { hasRescheduleTimeEvidence, matchesClaimedReminderTime, reminderDatesIn } from "./reminderTimeEvidence";

export type AlarmStatus = "exact" | "approximate" | "blocked" | "unavailable";
export interface ReminderAlarmPort {
  reconcile(expectedId?: string): Promise<AlarmStatus>;
  exactSettings(): Promise<void>;
  allowNotifications(): Promise<void>;
}
export interface ReminderEdit extends ReminderFields {
  readonly workspaceId: string;
  readonly category?: LocalReminderCategory;
  readonly suggestedTime?: true;
  readonly financial?: true;
  readonly needsFutureTime?: true;
  readonly draftId?: string;
  readonly id?: string;
  readonly revision?: number;
}
export interface ReminderTarget {
  readonly space: "test" | "main";
  readonly workspaceId: string;
  readonly id: string;
}

export function bindReminders(deps: AppControllerDeps, current: () => Workspace | null, db: () => SqlExecutor | null) {
  let recent: { scope: string; id: string } | undefined;
  let cancelled: { scope: string; reminder: LocalReminder } | undefined;
  let mutationRevision = 0;
  function failure(reason: string, message: string) {
    const requestId = deps.requestId();
    deps.logger.warn("reminder_failed", requestId, "mobile.reminder", { reason_code: reason });
    return { ok: false as const, message, requestId };
  }

  const { makeDraft, makeFinancialDraft, reminderDraft, removeDraft } = bindReminderDrafts(deps, current, failure);

  async function handleMessage(workspace: Workspace, text: string, semanticAvailable = false, scope?: string) {
    if (workspace.type !== "personal") return { card: makeDraft(workspace, text) };
    if (!isReminderRequest(text.normalize("NFKC").replace(/[\u200b-\u200d\u2060\ufeff]/g, "").replace(/\s+/g, " "))) return undefined;
    const fields = parseReminderRequest(text, new Date(deps.now()), true);
    if (semanticAvailable && (!fields || /[，,；;。！？!?\r\n]/.test(fields.title))) return undefined;
    if (!fields || !fields.time || reminderTime(fields)! <= new Date(deps.now()).valueOf()) {
      failure("reminder_draft_invalid", "请核对提醒日期、时间和事项。");
      return { text: "请核对提醒日期、时间和事项，填写明确的未来时间。" };
    }
    return persistAssistantReminder(workspace, fields, scope);
  }

  async function persistAssistantReminder(workspace: Workspace, fields: ReminderFields, scope?: string) {
    if (!authorize(workspace.id)) return { ok: false as const, text: "账本已切换，请重新发送提醒。" };
    const storage = db();
    if (!storage) return { ok: false as const, text: "本机提醒暂不可用，请重试。" };
    try {
      const duplicate = queryReminders(storage, workspace.id, fields.date.slice(0, 7))
        .find(item => item.date === fields.date && item.time === fields.time && item.title === fields.title.trim());
      if (duplicate) {
        if (scope) recent = { scope, id: duplicate.id };
        return { ok: true as const, text: `已有提醒：${fields.date} ${fields.time} · ${fields.title}。可在日历编辑。` };
      }
      const revision = mutationRevision + 1;
      const saved = await saveReminder({ ...fields, workspaceId: workspace.id });
      if (!saved.ok) return { ok: false as const, text: saved.message };
      if (revision === mutationRevision) {
        if (scope) recent = { scope, id: saved.id };
        cancelled = undefined;
      }
      const status = saved.status === "exact" ? "系统提醒已排程。" : saved.status === "approximate" ? "系统通知可能延迟。" : "系统通知当前不可用。";
      return { ok: true as const, text: `已保存提醒：${fields.date} ${fields.time} · ${fields.title}。${status}可在日历编辑。` };
    } catch {
      failure("storage_read_failed", "提醒没有读取。");
      return { ok: false as const, text: "本机提醒暂不可用，请重试。" };
    }
  }

  function prepareCreate(workspace: Workspace, scope: string, text: string, input: {
    date: string; time?: string; source: string; title: string; timeSource?: string;
  }, sentAt: string) {
    const { date, time, source, title, timeSource } = input;
    if (timeSource && (!text.includes(timeSource) || title.includes(timeSource) || source.includes(timeSource))) return null;
    if (!text.includes(source) || !text.includes(title) || source.includes(title)) return null;
    const datePattern = /今天|明天|后天|\d{4}-\d{2}-\d{2}|(?:\d{4}\s*年\s*)?(?:\d{1,2}\s*月\s*)?\d{1,2}\s*[日号]/g;
    const temporalText = expandCompactDayPart(text.replace(title, ""));
    if (temporalText.match(datePattern)?.length !== 1) return null;
    const dateTime = parseReminderRequest(`提醒我${expandCompactDayPart(source + (timeSource ?? ""))} 核对时间`, new Date(sentAt), true);
    if (!dateTime?.time || dateTime.title !== "核对时间" || dateTime.date !== date ||
        (time === undefined ? !dateTime.suggestedTime : dateTime.suggestedTime || dateTime.time !== time) ||
        !matchesClaimedReminderTime(temporalText, date, dateTime.time, new Date(sentAt), !!time)) return null;
    const originalBody = text.replace(source, "").replace(timeSource ?? "", "").trim();
    const keepOriginal = /[\p{Nd}]/u.test(originalBody.normalize("NFKC")) || hasCurrencyNotation(originalBody);
    const fields = { date, time: dateTime.time, title: keepOriginal ? originalBody : title };
    if ((reminderTime(fields) ?? 0) <= new Date(deps.now()).valueOf()) return null;
    return { detail: `${date} ${fields.time} · ${fields.title}${dateTime.suggestedTime ? "（建议时间）" : ""}`,
      apply: () => persistAssistantReminder(workspace, fields, scope) };
  }

  function freezeReference(workspace: Workspace, scope: string) {
    const revision = mutationRevision;
    const id = recent?.scope === scope ? recent.id : undefined;
    const storage = db();
    const selected = id && storage ? findReminder(storage, workspace.id, id) : null;
    const state: "active" | "fired" | "cancelled" | undefined = selected ? (selected.state === "attempted" ? "fired" : "active") :
      (id && cancelled?.scope === scope && cancelled.reminder.id === id ? "cancelled" : undefined);
    return {
      reference: id ? "R1" as const : undefined,
      state,
      description: selected ? `${selected.date} ${selected.time} · ${selected.title}` : undefined,
      title: selected?.title,
      hasMultipleNamedTargets: (text: string) => !!(storage && countReminderTargets(storage, workspace.id, text) > 1),
      matchesTitle: (title: string) => !!(selected && storage && title === selected.title &&
        queryReminders(storage, workspace.id, selected.date.slice(0, 7)).filter(row => row.date === selected.date && row.title === title).length === 1),
      valid: () => {
        if (!id || recent?.scope !== scope || recent.id !== id || mutationRevision !== revision || !authorize(workspace.id)) return false;
        const current = storage ? findReminder(storage, workspace.id, id) : null;
        return (current?.revision ?? null) === (selected?.revision ?? null);
      },
    };
  }

  function assistantList(workspace: Workspace, text: string, date: string, source: string, sentAt: string, offsetDays?: number, title?: string) {
    if (!text.includes(source) || (title && !text.includes(title))) return null;
    const day = new Date(sentAt);
    const parsed = parseReminderRequest(`提醒我${source} 核对日期`, day, true);
    const evidence = parsed?.title === "核对日期" ? parsed.date : undefined;
    if (evidence !== undefined && evidence !== date) return null;
    if (offsetDays !== undefined) {
      day.setDate(day.getDate() + offsetDays);
      if (localDay(day) !== date) return null;
    } else if (evidence === undefined) return null;
    const storage = db();
    if (!storage || !authorize(workspace.id)) return null;
    const reminders = queryReminders(storage, workspace.id, date.slice(0, 7)).filter(row => row.date === date && (title === undefined || row.title === title));
    if (!reminders.length) return `${date} 没有本机提醒。`;
    const rows = reminders.slice(0, 12).map(row => `${row.time} · ${row.title}`);
    if (reminders.length > rows.length) rows.push(`另有 ${reminders.length - rows.length} 条，请打开日历查看。`);
    return [date, ...rows].join("\n");
  }

  function targetMatches(workspace: Workspace, scope: string, text: string, target: ReminderProposalTarget, sentAt: string,
    action: "copy" | "cancel" | "reschedule" | "snooze", requireQuotedClock = false): boolean {
    const storage = db();
    if (!storage || recent?.scope !== scope || !authorize(workspace.id) || !text.includes(target.targetSource)) return false;
    const original = findReminder(storage, workspace.id, recent.id);
    if (!original) return false;
    const { targetTitle, targetDate, targetDateSource, targetTime, targetTimeSource, targetSource } = target;
    const explicit = target.targetKind === "explicit";
    if (explicit && (targetTitle !== original.title || !targetSource.includes(targetTitle))) return false;
    const datePattern = /今天|明天|后天|\d{4}-\d{2}-\d{2}|\d{1,2}月\s*\d{1,2}[日号]/g;
    const quotedDates = targetSource.normalize("NFKC").match(datePattern);
    const date = quotedDates ?? (action === "cancel" && !explicit && targetDate && !targetDateSource
      ? text.normalize("NFKC").match(datePattern) : null) ?? [];
    if (targetDateSource) {
      const evidence = reminderDatesIn(targetDateSource, sentAt);
      if (!text.includes(targetDateSource) || evidence.length !== 1 || evidence[0] !== original.date ||
          !matchesClaimedReminderTime(targetDateSource, original.date, original.time, new Date(sentAt))) return false;
    }
    if (date.length > 1 || (targetDate && (targetDate !== original.date || (!targetDateSource && date.length !== 1)))) return false;
    if ((explicit || targetDate) && date[0] && parseReminderRequest(`提醒我${date[0]} 核对日期`, new Date(sentAt), true)?.date !== original.date) return false;
    if (targetTime && targetTime !== original.time) return false;
    if (targetTimeSource && !text.includes(targetTimeSource)) return false;
    if ((explicit || targetTime || targetTimeSource) && !matchesClaimedReminderTime(targetTimeSource ?? targetSource, original.date, original.time, new Date(sentAt), !!targetTime || ((action !== "copy" || requireQuotedClock) && !!targetTimeSource))) return false;
    if (!explicit) return true;
    return countReminderTargets(storage, workspace.id, targetSource, date.length || targetDateSource ? original.date : undefined, targetTime) === 1;
  }

  function prepareReschedule(workspace: Workspace, scope: string, text: string, time: string, source: string, sentAt: string) {
    if (recent?.scope !== scope || !authorize(workspace.id)) return { ok: false as const, text: "请明确要修改的提醒和新时间。" };
    const storage = db();
    const original = storage ? findReminder(storage, workspace.id, recent.id) : null;
    if (!original) return { ok: false as const, text: "找不到最近的提醒，请从日历打开。" };
    const dates = reminderDatesIn(text, sentAt);
    if (dates.length > 1 || (dates.length === 1 && dates[0] !== original.date)) {
      return { ok: false as const, text: "请核对原提醒的日期与时刻。" };
    }
    if (!hasRescheduleTimeEvidence(text, source, original.date, original.time, time, new Date(deps.now()))) return { ok: false as const, text: "请明确新时间。" };
    if (original.time === time) return { ok: false as const, text: `提醒时间已是 ${original.date} ${time}。` };
    return { ok: true as const, detail: `${original.date} ${original.time} → ${time} · ${original.title}`,
      apply: async () => {
        const saved = await saveReminder({ ...original, time });
        if (!saved.ok) return { ok: false as const, text: saved.message };
        cancelled = undefined;
        const notification = saved.status === "exact" ? "系统提醒已重新排程。" :
          saved.status === "approximate" ? "系统通知可能延迟。" : "系统通知当前不可用。";
        return { ok: true as const, text: `已改期：${original.date} ${time} · ${original.title}。${notification}` };
      } };
  }

  function prepareCopy(workspace: Workspace, scope: string, text: string, destination: string | undefined, source: string, sentAt: string, requireOriginalDate = false) {
    const storage = db();
    if (!storage || recent?.scope !== scope || !authorize(workspace.id) || !text.includes(source)) return { ok: false as const, text: "请明确要再次提醒的事项。" };
    const original = findReminder(storage, workspace.id, recent.id);
    const sourceDates = reminderDatesIn(source, sentAt), date = destination ?? (sourceDates.length === 1 ? sourceDates[0] : undefined);
    const all = reminderDatesIn(text, sentAt);
    const destinations = all.filter(candidate => candidate === date);
    const otherDates = all.filter(candidate => candidate !== date);
    if (!original || !date || destinations.length !== 1 || !sourceDates.includes(date) || original.date === date ||
        otherDates.length > 1 || (requireOriginalDate && otherDates.length !== 1) || otherDates.some(candidate => candidate !== original.date) ||
        !matchesClaimedReminderTime(text, original.date, original.time, new Date(sentAt))) {
      return { ok: false as const, text: "请明确另一个提醒日期。" };
    }
    if ((reminderTime({ ...original, date }) ?? 0) <= new Date(deps.now()).valueOf()) return { ok: false as const, text: "复制后的提醒需要晚于当前时间。" };
    const duplicate = queryReminders(storage, workspace.id, date.slice(0, 7))
      .some(item => item.date === date && item.time === original.time && item.title === original.title);
    if (duplicate) return { ok: false as const, text: `已有提醒：${date} ${original.time} · ${original.title}。` };
    return { ok: true as const, detail: `${original.title} · ${original.date} → ${date} ${original.time}`,
      apply: async () => {
        const saved = await saveReminder({ title: original.title, time: original.time, date, category: original.category, workspaceId: workspace.id });
        if (!saved.ok) return { ok: false as const, text: saved.message };
        cancelled = undefined;
        const notice = saved.status === "exact" ? "系统提醒已排程。" :
          saved.status === "approximate" ? "系统通知可能延迟。" : "系统通知当前不可用。";
        return { ok: true as const, text: `已添加提醒：${date} ${original.time} · ${original.title}。${notice}` };
      } };
  }

  function cancellationTarget(workspace: Workspace, scope: string, text: string, source: string, sentAt: string,
    targetKind: ReminderProposalTarget["targetKind"]): LocalReminder | null {
    const storage = db();
    if (!storage || recent?.scope !== scope || !authorize(workspace.id) ||
        !text.includes(source)) return null;
    const original = findReminder(storage, workspace.id, recent.id);
    const dates = reminderDatesIn(text, sentAt);
    if (!original || dates.length > 1 || (dates.length === 1 && dates[0] !== original.date) ||
        !matchesClaimedReminderTime(text, original.date, original.time, new Date(sentAt))) return null;
    if (queryReminders(storage, workspace.id, original.date.slice(0, 7)).filter(item => item.date === original.date).length > 1 &&
        dates[0] && targetKind === "reference") return null;
    return original;
  }

  async function cancelRecent(scope: string, original: LocalReminder) {
    const result = await finishReminder(original, false);
    if (!result.ok) return { ok: false as const, text: result.message };
    cancelled = { scope, reminder: original };
    return { ok: true as const, text: `已取消提醒：${original.date} ${original.time} · ${original.title}。` };
  }

  function prepareSnooze(workspace: Workspace, scope: string, text: string, source: string) {
    const storage = db();
    const original = storage && recent?.scope === scope && authorize(workspace.id) && text.includes(source)
      ? findReminder(storage, workspace.id, recent.id) : null;
    if (!storage || original?.state !== "attempted") return { ok: false as const, text: "请指定一条已经响过的提醒。" };
    return { ok: true as const, detail: `${original.date} ${original.time} · ${original.title} · 5 分钟后再响`,
      apply: async () => {
        const now = new Date(deps.now()).valueOf();
        if (!Number.isFinite(now) || !authorize(workspace.id) || !snoozeLocalReminder(storage, original, now + 5 * 60_000)) {
          return { ok: false as const, text: "提醒状态已变化，请重新发起操作。" };
        }
        mutationRevision++;
        const status = await syncReminders(original.id);
        const notice = status === "exact" ? "已排程，5 分钟后再响。" :
          status === "approximate" ? "已延后 5 分钟，系统通知可能延迟。" : "已记录延后 5 分钟，系统通知当前不可用。";
        return { ok: true as const, text: notice };
      } };
  }

  function prepareUndo(workspace: Workspace, scope: string, text: string, source: string) {
    const pending = cancelled;
    const storage = db();
    if (!pending || pending.scope !== scope || pending.reminder.workspaceId !== workspace.id || !authorize(workspace.id) ||
        !storage || !text.includes(source)) {
      return null;
    }
    const item = pending.reminder;
    return { detail: `${item.date} ${item.time} · ${item.title}`, apply: async () => {
      const at = reminderTime(item);
      if (at === null || at <= new Date(deps.now()).valueOf() || cancelled !== pending || !authorize(workspace.id)) {
        return { ok: false as const, text: "原提醒已过期或状态已变化，请查看日历。" };
      }
      try {
        saveLocalReminder(storage, workspace.id, item.id, item, at, undefined, item.revision + 1);
      } catch {
        return { ok: false as const, text: failure("reminder_conflict", "原提醒状态已经变化，请查看日历。").message };
      }
      cancelled = undefined;
      recent = { scope, id: item.id };
      mutationRevision++;
      const status = await syncReminders(item.id);
      const notification = status === "exact" ? "系统提醒已重新排程。" :
        status === "approximate" ? "系统通知可能延迟。" : "系统通知当前不可用。";
      return { ok: true as const, text: `已恢复提醒：${item.date} ${item.time} · ${item.title}。${notification}` };
    } };
  }

  async function syncReminders(expectedId?: string): Promise<AlarmStatus> {
    try {
      return await deps.reminderAlarms?.reconcile(expectedId) ?? "unavailable";
    } catch {
      failure("schedule_unavailable", "系统通知暂不可用。");
      return "unavailable";
    }
  }

  function authorize(workspaceId: string) {
    return current()?.id === workspaceId && deps.actor.authorizedWorkspaceIds.includes(workspaceId);
  }

  async function saveReminder(input: ReminderEdit) {
    const openedDraft = input.draftId ? reminderDraft(input.draftId) : null;
    if (!authorize(input.workspaceId) || (input.draftId && !openedDraft)) {
      return failure("workspace_or_expired", "提醒草稿已失效，或属于另一个账本。");
    }
    if (input.category !== undefined && (!isLocalReminderCategory(input.category) ||
      (input.category !== "reminder" && current()?.type !== "personal") ||
      (openedDraft?.financial && input.category !== "reminder" && input.category !== "subscription"))) {
      return failure("reminder_category", "请选择此账本可用的提醒类型。");
    }
    const storage = db();
    if (!storage) return failure("storage_unavailable", "本机提醒暂不可用。");
    const at = reminderTime(input);
    if (at === null || at <= new Date(deps.now()).valueOf()) return failure("reminder_time", "请填写有效的事项和未来时间。");
    if ((input.id === undefined) !== (input.revision === undefined) || (input.draftId && input.id)) {
      return failure("reminder_conflict", "提醒已变化，请重新打开。");
    }
    const id = input.id ?? deps.entryId();
    try {
      const saved = saveLocalReminder(storage, input.workspaceId, id, { ...input, title: input.title.trim() }, at, input.revision);
      if (!saved) return failure("reminder_conflict", "提醒已变化，请重新打开。");
      mutationRevision++;
    } catch {
      return failure("storage_write_failed", "提醒没有保存，请重试。");
    }
    if (input.draftId) removeDraft(input.draftId);
    deps.logger.info("reminder_saved", deps.requestId(), "mobile.reminder", { reason_code: input.id ? "edited" : "created" });
    return { ok: true as const, status: await syncReminders(id), id };
  }

  async function finishReminder(input: Pick<LocalReminder, "id" | "workspaceId" | "revision">, keep: boolean) {
    const storage = db();
    if (!storage || !authorize(input.workspaceId)) return failure("workspace_or_expired", "这条提醒不属于当前账本。");
    try {
      if (!(keep ? acknowledgeLocal(storage, input, Date.parse(deps.now())) : deleteLocalReminder(storage, input.workspaceId, input.id, input.revision))) return failure("reminder_conflict", "提醒已变化，请重新打开。");
      mutationRevision++;
    } catch {
      return failure("storage_write_failed", "提醒状态没有更新，请重试。");
    }
    deps.logger.info("reminder_saved", deps.requestId(), "mobile.reminder", { reason_code: keep ? "acknowledged" : "cancelled" });
    return { ok: true as const, status: await syncReminders() };
  }

  function localReminders(month: string) {
    const workspace = current();
    const storage = db();
    if (!workspace || !storage || !/^\d{4}-\d{2}$/.test(month)) return [];
    try { return queryReminders(storage, workspace.id, month); }
    catch { failure("storage_read_failed", "提醒没有读取。"); return []; }
  }

  function openReminder(target: ReminderTarget) {
    const storage = db();
    if (!storage || !deps.actor.authorizedWorkspaceIds.includes(target.workspaceId)) return null;
    try { return findReminder(storage, target.workspaceId, target.id); }
    catch { failure("storage_read_failed", "提醒没有读取。"); return null; }
  }

  function blankReminder(date: string): ReminderEdit | null {
    const workspace = current();
    if (!workspace) return null;
    const now = new Date(deps.now());
    now.setMinutes(now.getMinutes() + 60);
    const today = localDay(now);
    return { workspaceId: workspace.id, date: date < today ? today : date,
      time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`, title: "" };
  }

  function exactReminderSettings() {
    return deps.reminderAlarms?.exactSettings().then(() => true).catch(() => {
      failure("settings_unavailable", "系统设置暂不可用。");
      return false;
    }) ?? Promise.resolve(false);
  }

  async function allowReminderNotifications() {
    try { await deps.reminderAlarms?.allowNotifications(); }
    catch { failure("settings_unavailable", "系统设置暂不可用。"); }
    return syncReminders();
  }

  return {
    makeFinancialDraft, handleMessage, assistantList, freezeReference, targetMatches, prepareCreate, prepareReschedule, prepareCopy, prepareSnooze, cancellationTarget, cancelRecent, prepareUndo,
    api: { reminderDraft, blankReminder, localReminders, saveReminder, openReminder, syncReminders, exactReminderSettings, allowReminderNotifications,
      cancelReminder: (input: Parameters<typeof finishReminder>[0]) => finishReminder(input, false),
      acknowledgeReminder: (input: Parameters<typeof finishReminder>[0]) => finishReminder(input, true),
      dueReminder() {
        const ws = current(), storage = db();
        if (!storage || ws?.type !== "personal" || !authorize(ws.id)) return null;
        try { return firstDueReminder(storage, ws.id, Date.parse(deps.now())); }
        catch { failure("storage_read_failed", "无法读取到期提醒。"); return null; }
      } },
  };
}
