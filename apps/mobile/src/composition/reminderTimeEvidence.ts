import { parseReminderRequest } from "@flowbook/core";

function clocks(raw: string, date: string, now: Date): readonly (string | null)[] {
  const text = raw.normalize("NFKC");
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
  if (!quoted.length || quoted.at(-1) !== time || all.at(-1) !== time || all.some(clock => clock === null)) return false;
  // A second clock is only corroborating evidence when it names the time already scheduled.
  return all.length === 1 || (all.length === 2 && all[0] === originalTime && time !== originalTime);
}
