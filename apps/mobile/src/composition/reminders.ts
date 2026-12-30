import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import {
  isLocalReminderCategory, isReminderRequest, localDay, parseReminderRequest, reminderTime,
  type LocalReminderCategory, type ReminderFields, type Workspace,
} from "@flowbook/core";
import {
  deleteLocalReminder, findReminder, queryReminders, saveLocalReminder, type LocalReminder,
} from "../adapters/sqlite/localReminders";
import type { AppControllerDeps } from "./appControllerTypes";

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
  const drafts = new Map<string, ReminderEdit>();
  let recent: { scope: string; id: string } | undefined;
  function failure(reason: string, message: string) {
    const requestId = deps.requestId();
    deps.logger.warn("reminder_failed", requestId, "mobile.reminder", { reason_code: reason });
    return { ok: false as const, message, requestId };
  }

  function makeDraft(workspace: Workspace, text: string) {
    if (!isReminderRequest(text)) return undefined;
    const fields = parseReminderRequest(text, new Date(deps.now()), workspace.type === "personal");
    if (!fields) {
      if (workspace.type === "personal") failure("reminder_draft_invalid", "请核对提醒日期、时间和事项。");
      return null;
    }
    const id = deps.entryId();
    drafts.set(id, { ...fields, workspaceId: workspace.id, draftId: id });
    return { id, title: fields.title, amountMinor: null, workspaceType: workspace.type, suggestedTime: fields.suggestedTime, needsFutureTime: fields.needsFutureTime };
  }

  async function handleMessage(workspace: Workspace, text: string, semanticAvailable = false, scope?: string) {
    if (workspace.type !== "personal") return { card: makeDraft(workspace, text) };
    if (!isReminderRequest(text.normalize("NFKC").replace(/[\u200b-\u200d\u2060\ufeff]/g, "").replace(/\s+/g, " "))) return undefined;
    const fields = parseReminderRequest(text, new Date(deps.now()), true);
    if (semanticAvailable && (!fields || /[，,；;。！？!?\r\n]/.test(fields.title))) return undefined;
    if (!fields || !fields.time || reminderTime(fields)! <= new Date(deps.now()).valueOf()) {
      failure("reminder_draft_invalid", "请核对提醒日期、时间和事项。");
      return { text: "请核对提醒日期、时间和事项，填写明确的未来时间。" };
    }
    if (!authorize(workspace.id)) return { text: "账本已切换，请重新发送提醒。" };
    const storage = db();
    if (!storage) return { text: "本机提醒暂不可用，请重试。" };
    try {
      const duplicate = queryReminders(storage, workspace.id, fields.date.slice(0, 7))
        .find(item => item.date === fields.date && item.time === fields.time && item.title === fields.title.trim());
      if (duplicate) {
        if (scope) recent = { scope, id: duplicate.id };
        return { text: `已有提醒：${fields.date} ${fields.time} · ${fields.title}。可在日历编辑。` };
      }
      const saved = await saveReminder({ ...fields, workspaceId: workspace.id });
      if (!saved.ok) return { text: saved.message };
      if (scope) recent = { scope, id: saved.id };
      const status = saved.status === "exact" ? "系统提醒已排程。" : saved.status === "approximate" ? "系统通知可能延迟。" : "系统通知当前不可用。";
      return { text: `已保存提醒：${fields.date} ${fields.time} · ${fields.title}。${status}可在日历编辑。` };
    } catch {
      failure("storage_read_failed", "提醒没有读取。");
      return { text: "本机提醒暂不可用，请重试。" };
    }
  }

  function recentReference(scope: string): "R1" | undefined {
    return recent?.scope === scope ? "R1" : undefined;
  }

  async function reschedule(workspace: Workspace, scope: string, text: string, time: string, source: string) {
    if (recent?.scope !== scope || !authorize(workspace.id) || text.normalize("NFKC").trim() !==
        `改到${source.normalize("NFKC").trim()}`) return "请明确要修改的提醒和新时间。";
    const storage = db();
    const original = storage ? findReminder(storage, workspace.id, recent.id) : null;
    if (!original) return "找不到最近的提醒，请从日历打开。";
    const evidenceTitle = "核对时刻";
    const fields = parseReminderRequest(`提醒我${original.date} ${source} ${evidenceTitle}`, new Date(deps.now()), true);
    if (fields?.title !== evidenceTitle || fields.time !== time) return "请明确新时间。";
    if (original.time === time) return `提醒时间已是 ${original.date} ${time}。`;
    const saved = await saveReminder({ ...original, time });
    if (!saved.ok) return saved.message;
    const notification = saved.status === "exact" ? "系统提醒已重新排程。" :
      saved.status === "approximate" ? "系统通知可能延迟。" : "系统通知当前不可用。";
    return `已改期：${original.date} ${time} · ${original.title}。${notification}`;
  }

  async function syncReminders(expectedId?: string): Promise<AlarmStatus> {
    try {
      return await deps.reminderAlarms?.reconcile(expectedId) ?? "unavailable";
    } catch {
      failure("schedule_unavailable", "系统通知暂不可用。");
      return "unavailable";
    }
  }

  function reminderDraft(id: string): ReminderEdit | null {
    const draft = drafts.get(id);
    return draft?.workspaceId === current()?.id ? draft ?? null : null;
  }

  function authorize(workspaceId: string) {
    return current()?.id === workspaceId && deps.actor.authorizedWorkspaceIds.includes(workspaceId);
  }

  async function saveReminder(input: ReminderEdit) {
    if (!authorize(input.workspaceId) || (input.draftId && !reminderDraft(input.draftId))) {
      return failure("workspace_or_expired", "提醒草稿已失效，或属于另一个账本。");
    }
    if (input.category !== undefined && (!isLocalReminderCategory(input.category) ||
      (input.category !== "reminder" && current()?.type !== "personal"))) {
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
    } catch {
      return failure("storage_write_failed", "提醒没有保存，请重试。");
    }
    if (input.draftId) drafts.delete(input.draftId);
    deps.logger.info("reminder_saved", deps.requestId(), "mobile.reminder", { reason_code: input.id ? "edited" : "created" });
    return { ok: true as const, status: await syncReminders(id), id };
  }

  async function cancelReminder(input: Pick<LocalReminder, "id" | "workspaceId" | "revision">) {
    const storage = db();
    if (!storage || !authorize(input.workspaceId)) return failure("workspace_or_expired", "这条提醒不属于当前账本。");
    try {
      if (!deleteLocalReminder(storage, input.workspaceId, input.id, input.revision)) return failure("reminder_conflict", "提醒已变化，请重新打开。");
    } catch {
      return failure("storage_write_failed", "提醒没有取消，请重试。");
    }
    deps.logger.info("reminder_saved", deps.requestId(), "mobile.reminder", { reason_code: "cancelled" });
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
    makeDraft, handleMessage, recentReference, reschedule, api: { reminderDraft, blankReminder, localReminders, saveReminder, cancelReminder, openReminder, syncReminders, exactReminderSettings, allowReminderNotifications },
  };
}
