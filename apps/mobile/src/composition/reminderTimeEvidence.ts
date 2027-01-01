import { localDay, expandCompactDayPart, parseReminderRequest } from "@flowbook/core";

export function reminderDateMentions(text: string): RegExpMatchArray[] {
  return [...text.matchAll(/今天|明天|后天|\d{4}-\d{2}-\d{2}|\d{1,2}月\s*\d{1,2}[日号]/g)];
}

export function reminderDatesIn(text: string, sentAt: string): (string | undefined)[] {
  return reminderDateMentions(text.normalize("NFKC"))
    .map(([token]) => parseReminderRequest(`提醒我${token} 核对日期`, new Date(sentAt), true)?.date);
}

export function reminderClocksIn(raw: string, date: string, now: Date): readonly (string | null)[] {
  const text = expandCompactDayPart(raw);
  return [...text.matchAll(/(?<![0-9零一二两三四五六七八九十])(?:上午|早上|中午|下午|傍晚|晚上)?\s*(?:[0-9]{1,2}:[0-9]{2}(?!\d)|(?:[0-9]+|[零一二两三四五六七八九十]+)\s*(?:点|时(?!间|候|钟))(?:半|[0-9]+分?)?)/g)]
    .map(match => parseReminderRequest(`提醒我${date} ${match[0].trim()} 时刻核对`, now, true)?.time ?? null);
}

export function matchesClaimedReminderTime(text: string, date: string, time: string, now: Date, required = false): boolean {
  const evidence = reminderClocksIn(text, date, now);
  return (!required && evidence.length === 0) || (evidence.length === 1 && evidence[0] === time);
}

export function hasRescheduleTimeEvidence(text: string, source: string, date: string, originalTime: string, time: string, now: Date): boolean {
  if (!text.includes(source)) return false;
  const quoted = reminderClocksIn(source, date, now);
  const all = reminderClocksIn(text, date, now);
  if (quoted.length !== 1 || quoted[0] !== time || all.filter(clock => clock === time).length !== 1) return false;
  // A second clock must name the time already scheduled, regardless of its position.
  return all.length === 1 || (all.length === 2 && all.includes(originalTime) && time !== originalTime);
}

// A model-only interpretation of a relative day can populate a confirmation card,
// but can never authorize a direct write or override another date in the input.
export function previewRelativeDay(text: string, proposal: {
  offsetDays: number; source: string; date: string; title: string; timeSource?: string; time?: string;
}, sentAt: string) {
  const {source, date, offsetDays, title, timeSource} = proposal;
  const now = new Date(sentAt);
  const day = new Date(now);
  day.setDate(day.getDate() + offsetDays);
  const original = text.replace(title, "");
  if (!text.includes(title) || !matchesClaimedReminderTime(original, date, proposal.time ?? "09:00", now, !!proposal.time) ||
      localDay(day) !== date || !text.includes(source) || text.indexOf(source) !== text.lastIndexOf(source) ||
      title.includes(source) || source.includes(title) || (timeSource && source.includes(timeSource)) ||
      reminderDateMentions(expandCompactDayPart(text)).length || reminderClocksIn(source, date, now).length) return null;
  return text.replace(source, " " + date + " ");
}
