import { expect, it } from "vitest";
import { parseReminderRequest } from "@flowbook/core";

const now = new Date(2026, 11, 29, 18);
it.each([
  "提醒我明天早上八点查看grok 4.8是否发布",
  "提醒我明天早上 ９ 点查看grok 4.8是否发布",
  "提醒我明天早上9\u200b点查看grok 4.8是否发布",
  "明天早上9点提醒我查看grok 4.8是否发布",
  "听我明天早上9点查看grok 4.8是否发布",
])("recognizes the explicit local reminder %s", text => {
  expect(parseReminderRequest(text, now, true)).toMatchObject({ date: "2026-12-30", title: "查看grok 4.8是否发布" });
});
it.each([
  ["提醒我30号订阅Grok 100美金的计划", "订阅Grok 100美金的计划"],
  ["提醒我12月30号订阅Grok100美金的计划", "订阅Grok100美金的计划"],
  ["提醒我 2026 年 12 月 30 日 订阅Grok", "订阅Grok"],
])("drafts %s with a clearly suggested time", (text, title) => {
  expect(parseReminderRequest(text, now, true)).toEqual({ title, date: "2026-12-30", time: "09:00", suggestedTime: true });
});
it("keeps the requested day across midnight and rejects impossible or passed dates", () => {
  expect(parseReminderRequest("提醒我明天早上9点还是10点查账", now, true)).toBeNull();
  expect(parseReminderRequest("提醒我明天9点或10点查账", now, true)).toBeNull();
  expect(parseReminderRequest("明天不要提醒我查账", now, true)).toBeNull();
  expect(parseReminderRequest("明天早上9点不要提醒我查账", now, true)).toBeNull();
  expect(parseReminderRequest("明天提醒我查账", now, true)).toMatchObject({ date: "2026-12-30", time: "09:00", title: "查账" });
  expect(parseReminderRequest("提醒我明天下午三点订阅", new Date(2026, 11, 31, 19), true))
    .toMatchObject({ date: "2027-01-01", time: "15:00" });
  expect(parseReminderRequest("提醒我29号订阅", now, true)).toMatchObject({ date: "2026-12-29", time: "", needsFutureTime: true });
  expect(parseReminderRequest("提醒我28号订阅", now, true)).toBeNull();
  expect(parseReminderRequest("提醒我2027年2月29日订阅", now, true)).toBeNull();
  expect(parseReminderRequest("提醒我明天下午25点订阅", now, true)).toBeNull();
  expect(parseReminderRequest("提醒我30号订阅", now)).toBeNull();
});
