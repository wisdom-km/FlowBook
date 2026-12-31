import { expandCompactDayPart, isReminderRequest, parseReminderRequest, reminderTime, type Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import type { ReminderEdit } from "./reminders";
import { reminderClocksIn, reminderDatesIn } from "./reminderTimeEvidence";

export function bindReminderDrafts(deps: AppControllerDeps, current: () => Workspace | null,
  report: (reason: string, message: string) => void) {
  const drafts = new Map<string, { readonly input: ReminderEdit; readonly valid?: () => boolean }>();

  function makeDraft(workspace: Workspace, text: string) {
    if (!isReminderRequest(text)) return undefined;
    const fields = parseReminderRequest(text, new Date(deps.now()), workspace.type === "personal");
    if (!fields) {
      if (workspace.type === "personal") report("reminder_draft_invalid", "请核对提醒日期、时间和事项。");
      return null;
    }
    const id = deps.entryId();
    drafts.set(id, { input: { ...fields, workspaceId: workspace.id, draftId: id } });
    return { id, title: fields.title, amountMinor: null, workspaceType: workspace.type, suggestedTime: fields.suggestedTime, needsFutureTime: fields.needsFutureTime };
  }

  function makeFinancialDraft(workspace: Workspace, text: string, sentAt: string, valid: () => boolean) {
    const dates = reminderDatesIn(expandCompactDayPart(text), sentAt);
    const date = dates.length === 1 ? dates[0] ?? "" : "";
    const now = new Date(sentAt);
    const clocks = date ? reminderClocksIn(text, date, now) : [];
    const trialTime = !date ? "" : clocks.length === 0 ? "09:00" : clocks.length === 1 ? clocks[0] ?? "" : "";
    const instant = reminderTime({ title: "核对提醒时间", date, time: trialTime });
    const time = instant !== null && instant > now.valueOf() ? trialTime : "";
    const id = deps.entryId();
    drafts.set(id, { valid, input: { workspaceId: workspace.id, draftId: id, financial: true, title: text, date, time,
      ...(time && clocks.length === 0 ? { suggestedTime: true } : {}) } });
    return { id, title: "手动设置财务提醒", amountMinor: null, workspaceType: workspace.type, reminderDraft: true as const };
  }

  function reminderDraft(id: string): ReminderEdit | null {
    const draft = drafts.get(id);
    return draft && draft.input.workspaceId === current()?.id && (draft.valid?.() ?? true) ? draft.input : null;
  }

  return { makeDraft, makeFinancialDraft, reminderDraft, removeDraft: (id: string) => drafts.delete(id) };
}
