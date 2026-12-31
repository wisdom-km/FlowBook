export interface ReminderFields {
  readonly title: string;
  readonly date: string;
  readonly time: string;
}

export const localReminderCategories = ["reminder", "subscription", "repayment", "loan"] as const;
export type LocalReminderCategory = typeof localReminderCategories[number];

export function isLocalReminderCategory(value: unknown): value is LocalReminderCategory {
  return localReminderCategories.some(category => category === value);
}

export function localDay(date: Date): string {
  const pad = (digit: number) => String(digit).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function expandCompactDayPart(text: string): string {
  return text.normalize("NFKC").replace(/([今明])([早晨晚])(?=\s*[0-9零一二两三四五六七八九十])/gu,
    (_, day: string, period: string) => `${day}天${period === "晚" ? "晚上" : "早上"}`);
}

export function reminderTime(fields: ReminderFields): number | null {
  if (!fields.title.trim() || fields.title.trim().length > 120 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(fields.date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(fields.time)) return null;
  const instant = new Date(`${fields.date}T${fields.time}:00`);
  if (!Number.isFinite(instant.valueOf()) || localDay(instant) !== fields.date ||
      instant.getHours() !== Number(fields.time.slice(0, 2)) || instant.getMinutes() !== Number(fields.time.slice(3))) return null;
  return instant.getTime();
}

const digits = "零一二三四五六七八九";
function hourOf(value: string): number {
  if (/^\d{1,2}$/.test(value)) return Number(value);
  if (value === "两") return 2;
  const parts = value.split("十");
  if (parts.length === 1) return digits.indexOf(value);
  if (parts.length !== 2) return -1;
  return (parts[0] ? digits.indexOf(parts[0]) : 1) * 10 + (parts[1] ? digits.indexOf(parts[1]) : 0);
}

export function isReminderRequest(text: string): boolean {
  return /^(?:请\s*)?(?:提醒我|帮我设置(?:一个)?提醒)/.test(text.trim()) ||
    /^(?:今天|明天|后天).*提醒我/.test(text.trim()) || /^听我(?:今天|明天|后天).+查看/.test(text.trim());
}

function parseTimedReminder(text: string, now: Date): ReminderFields | null {
  const match = /^(?:请\s*)?(?:提醒我|帮我设置(?:一个)?提醒)[，：:\s]*(今天|明天|后天|\d{4}-\d{2}-\d{2})\s*(上午|早上|中午|下午|晚上|傍晚)?\s*(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*(?:(?:点|时)(半|\d{1,2}分?)?|[:：](\d{2}))[，、：:\s]*(.+)$/u.exec(text.trim());
  if (!match) return null;
  const [, day, period, hourText, afterPoint, colonMinute, title] = match;
  let hour = hourOf(hourText ?? "");
  if (hour < 0 || hour > (period ? 12 : 23) || (period && hour === 0)) return null;
  if (period === "下午" || period === "晚上" || period === "傍晚" || (period === "中午" && hour < 11)) hour = hour % 12 + 12;
  if ((period === "上午" || period === "早上") && hour === 12) return null;
  const minute = afterPoint === "半" ? 30 : Number(afterPoint?.replace(/分$/, "") ?? colonMinute ?? "0");
  if (minute > 59) return null;
  const date = new Date(now);
  date.setDate(date.getDate() + (day === "后天" ? 2 : day === "明天" ? 1 : 0));
  const fields = { title: title?.trim() ?? "", date: day?.includes("-") ? day : localDay(date),
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
  return reminderTime(fields) === null ? null : fields;
}


export function parseReminderRequest(text: string, now: Date, allowSuggestedTime = false): (ReminderFields & { readonly suggestedTime?: true; readonly needsFutureTime?: true }) | null {
  if (!allowSuggestedTime) return parseTimedReminder(text, now);
  text = text.normalize("NFKC").replace(/[\u200b-\u200d\u2060\ufeff]/g, "").replace(/\s+/g, " ").trim();
  if (/(?:不要|不用|别|取消)\s*提醒/.test(text)) return null;
  text = text.replace(/^(今天|明天|后天)\s*((?:(?:上午|早上|中午|下午|晚上)\s*)?(?:\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*(?:点|时)(?:半|\d{1,2}分?)?)?\s*提醒我/, "提醒我$1$2");
  if (/^听我(?:今天|明天|后天).+查看/.test(text)) text = text.replace(/^听我/, "提醒我");
  if (/(?:还是|或者|或是|或)\s*(?:上午|早上|中午|下午|晚上)?\s*(?:\d+|[零一二两三四五六七八九十]+)\s*(?:点|时|:)/.test(text)) return null;
  const match = /^(?:请\s*)?(?:提醒我|帮我设置(?:一个)?提醒)[，：:\s]*(?:(今天|明天|后天)|(\d{4}-\d{2}-\d{2})|(?:(\d{4})\s*年\s*)?(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*[日号])\s*[，、：:\s]*(.+)$/u.exec(text.trim());
  if (!match || !Number.isFinite(now.valueOf())) return null;
  const [, relative, iso, year, month, day, remainder] = match;
  const pad = (value: number | string) => String(value).padStart(2, "0");
  const relativeDay = new Date(now);
  relativeDay.setDate(relativeDay.getDate() + (relative === "后天" ? 2 : relative === "明天" ? 1 : 0));
  const date = iso ?? (relative ? localDay(relativeDay) : `${year ?? now.getFullYear()}-${pad(month ?? now.getMonth() + 1)}-${pad(day ?? 0)}`);
  // Incomplete calendar dates refer to the current local month or year. A past
  // date must be clarified explicitly rather than rolled into another period.
  if (date < localDay(now)) return null;
  const title = remainder?.trim() ?? "";
  if (/^(?:上午|早上|中午|下午|晚上|傍晚|(?:\d+|[零一二两三四五六七八九十]+)\s*(?:点|时|[:：]))/.test(title)) {
    return parseTimedReminder(`提醒我${date} ${title}`, now);
  }
  const fields = { title, date, time: "09:00", suggestedTime: true as const };
  const at = reminderTime(fields);
  if (at === null) return null;
  if (at <= now.getTime()) return { title, date, time: "", needsFutureTime: true };
  return fields;
}
