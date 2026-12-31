import { parseReminderRequest } from "@flowbook/core";

export function reminderDateMentions(text: string): RegExpMatchArray[] {
  return [...text.matchAll(/今天|明天|后天|\d{4}-\d{2}-\d{2}|\d{1,2}月\s*\d{1,2}[日号]/g)];
}

export function reminderDatesIn(text: string, sentAt: string): (string | undefined)[] {
  return reminderDateMentions(text.normalize("NFKC"))
    .map(([token]) => parseReminderRequest(`提醒我${token} 核对日期`, new Date(sentAt), true)?.date);
}

export function expandCompactDayPart(text: string): string {
  return text.normalize("NFKC").replace(/([今明])([早晨晚])(?=\s*[0-9零一二两三四五六七八九十])/gu,
    (_, day: string, period: string) => `${day}天${period === "晚" ? "晚上" : "早上"}`);
}

function clocks(raw: string, date: string, now: Date): readonly (string | null)[] {
  const text = expandCompactDayPart(raw);
  return [...text.matchAll(/(?<![0-9零一二两三四五六七八九十])(?:上午|早上|中午|下午|傍晚|晚上)?\s*(?:[0-9]{1,2}:[0-9]{2}(?!\d)|(?:[0-9]+|[零一二两三四五六七八九十]+)\s*(?:点|时(?!间|候|钟))(?:半|[0-9]+分?)?)/g)]
    .map(match => parseReminderRequest(`提醒我${date} ${match[0].trim()} 时刻核对`, now, true)?.time ?? null);
}

export function matchesClaimedReminderTime(text: string, date: string, time: string, now: Date, required = false): boolean {
  const evidence = clocks(text, date, now);
  return (!required && evidence.length === 0) || (evidence.length === 1 && evidence[0] === time);
}

export function hasRescheduleTimeEvidence(text: string, source: string, date: string, originalTime: string, time: string, now: Date): boolean {
  if (!text.includes(source)) return false;
  const quoted = clocks(source, date, now);
  const all = clocks(text, date, now);
  if (quoted.length !== 1 || quoted[0] !== time || all.filter(clock => clock === time).length !== 1) return false;
  // A second clock must name the time already scheduled, regardless of its position.
  return all.length === 1 || (all.length === 2 && all.includes(originalTime) && time !== originalTime);
}
