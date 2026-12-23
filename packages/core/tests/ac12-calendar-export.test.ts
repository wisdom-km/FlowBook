import { describe, expect, it } from "vitest";
import {
  buildMonthBoard,
  dayCell,
  exportCalendar,
  renderGeminiPrompt,
  renderIcs,
  type CalendarItem,
  type CalendarQuery,
  type RecurringRule,
} from "../src/index";
import { actor, capture, code, must } from "./ledgerFixture";

function rule(overrides: Partial<RecurringRule> & Pick<RecurringRule, "id" | "nextRunDate" | "ruleKind">): RecurringRule {
  return {
    workspaceId: "ws-p",
    name: overrides.id,
    mode: "auto_post",
    billingCycle: "monthly",
    intervalDays: null,
    accountId: "card-1",
    currency: "CNY",
    amountMinor: 1_000,
    autoRenew: true,
    trialEndDate: null,
    toCancel: false,
    remindDaysBefore: 3,
    status: "active",
    lastActualAmountMinor: null,
    ...overrides,
  };
}

function sources(): Pick<CalendarQuery, "year" | "month" | "rules" | "cards" | "agreements"> {
  return {
    year: 2026,
    month: 12,
    rules: [
      rule({ id: "sub", nextRunDate: "2026-12-05", ruleKind: "subscription", toCancel: true }),
      rule({ id: "bill", nextRunDate: "2026-12-06", ruleKind: "bill", lastActualAmountMinor: 2_000 }),
      rule({ id: "salary", nextRunDate: "2026-12-07", ruleKind: "salary" }),
      rule({ id: "mix-sub", nextRunDate: "2026-12-20", ruleKind: "subscription", toCancel: true }),
      rule({ id: "mix-bill", nextRunDate: "2026-12-20", ruleKind: "bill", lastActualAmountMinor: 2_000 }),
      rule({ id: "warn", nextRunDate: "2026-12-21", ruleKind: "bill", lastActualAmountMinor: 2_000 }),
    ],
    cards: [{ accountId: "card-1", title: "还款", dueDay: 8, remindDaysBefore: 1 }],
    agreements: [
      { id: "lend", date: "2026-12-09", kind: "lending", title: "借出", amountMinor: 10, currency: "CNY" },
      { id: "pay", date: "2026-12-10", kind: "payable", title: "应付", amountMinor: 20, currency: "CNY" },
      { id: "mix-pay", date: "2026-12-20", kind: "payable", title: "应付", amountMinor: 20, currency: "CNY" },
      { id: "warn-pay", date: "2026-12-21", kind: "payable", title: "应付", amountMinor: 20, currency: "CNY" },
    ],
  };
}

function board(query: CalendarQuery) {
  return must(buildMonthBoard(query));
}

function kinds(query: CalendarQuery, date: string): string[] {
  return dayCell(board(query), date).items.map((item) => item.kind);
}

describe("calendar board and export", () => {
  it("formats gemini amounts and stamps each ics event (AC-12)", () => {
    const usd: CalendarItem = {
      id: "usd",
      date: "2026-12-06",
      tone: "info",
      family: "subscription",
      kind: "renewal",
      title: "美元订阅",
      amountMinor: 3_000,
      currency: "USD",
      cycle: "monthly",
      intervalDays: null,
      remindDaysBefore: 1,
      accountId: "card-usd",
    };
    const jpy: CalendarItem = {
      ...usd,
      id: "jpy",
      date: "2026-12-07",
      title: "日元订阅",
      amountMinor: 1_500,
      currency: "JPY",
      accountId: "card-jpy",
    };
    const prompt = renderGeminiPrompt([jpy, usd]);
    expect(prompt).toContain("金额：USD 30.00");
    expect(prompt).toContain("金额：JPY 1500");
    expect(prompt).not.toContain("金额：3000");
    expect(prompt).not.toContain("金额：1500\n");
    const stamped = renderIcs([usd], "20261223T153045Z");
    expect(stamped).toContain("DTSTAMP:20261223T153045Z");
    expect(stamped).toContain("DESCRIPTION:金额：USD 30.00");
    expect(stamped).not.toContain("T000000Z");
  });

  it("applies the three personal and company filters (AC-12)", () => {
    const personalAll = { ...sources(), workspaceType: "personal" as const, filter: "all" as const };
    const personalSub = { ...sources(), workspaceType: "personal" as const, filter: "subscription" as const };
    const personalDebt = { ...sources(), workspaceType: "personal" as const, filter: "debt_and_card" as const };
    const companyAll = { ...sources(), workspaceType: "company" as const, filter: "all" as const };
    const companyFixed = { ...sources(), workspaceType: "company" as const, filter: "subscription_and_fixed" as const };
    const companyAr = { ...sources(), workspaceType: "company" as const, filter: "ar_ap" as const };
    expect(kinds(personalAll, "2026-12-05")).toEqual(["renewal"]);
    expect(kinds(personalAll, "2026-12-07")).toEqual(["salary"]);
    expect(kinds(personalAll, "2026-12-08")).toEqual(["card_due"]);
    expect(kinds(personalAll, "2026-12-09")).toEqual(["debt"]);
    expect(kinds(personalAll, "2026-12-10")).toEqual([]);
    expect(kinds(personalSub, "2026-12-05")).toEqual(["renewal"]);
    expect(kinds(personalSub, "2026-12-06")).toEqual([]);
    expect(kinds(personalDebt, "2026-12-08")).toEqual(["card_due"]);
    expect(kinds(personalDebt, "2026-12-09")).toEqual(["debt"]);
    expect(kinds(personalDebt, "2026-12-05")).toEqual([]);
    expect(kinds(companyAll, "2026-12-06")).toEqual(["bill"]);
    expect(kinds(companyAll, "2026-12-10")).toEqual(["ar_ap"]);
    expect(kinds(companyAll, "2026-12-08")).toEqual([]);
    expect(kinds(companyAll, "2026-12-09")).toEqual([]);
    expect(kinds(companyFixed, "2026-12-05")).toEqual(["renewal"]);
    expect(kinds(companyFixed, "2026-12-06")).toEqual(["bill"]);
    expect(kinds(companyFixed, "2026-12-07")).toEqual([]);
    expect(kinds(companyAr, "2026-12-10")).toEqual(["ar_ap"]);
    expect(kinds(companyAr, "2026-12-05")).toEqual([]);
  });

  it("keeps danger above warning above info and clamps a card due day (AC-12)", () => {
    const companyAll = { ...sources(), workspaceType: "company" as const, filter: "all" as const };
    expect(dayCell(board(companyAll), "2026-12-20").tone).toBe("danger");
    expect(dayCell(board(companyAll), "2026-12-21").tone).toBe("warning");
    expect(dayCell(board(companyAll), "2026-12-10").tone).toBe("info");
    expect(dayCell(board(companyAll), "2026-12-01").tone).toBe("info");
    const february = board({
      year: 2026,
      month: 2,
      workspaceType: "personal",
      filter: "debt_and_card",
      rules: [],
      cards: [{ accountId: "card-1", title: "还款", dueDay: 31, remindDaysBefore: 1 }],
      agreements: [],
    });
    expect(dayCell(february, "2026-02-28").items.map((item) => item.kind)).toEqual(["card_due"]);
    expect(code(buildMonthBoard({ ...companyAll, month: 0 }))).toBe("recurring_rule_rejected");
  });

  it("isolates workspaces and raises overdue or soon tones from today (AC-12)", () => {
    const own = rule({ id: "own", nextRunDate: "2026-12-01", ruleKind: "subscription" });
    const other = rule({ id: "other", nextRunDate: "2026-12-02", ruleKind: "subscription", workspaceId: "ws-co" });
    const dueToday = rule({ id: "today", nextRunDate: "2026-12-10", ruleKind: "subscription" });
    const soon = rule({ id: "soon", nextRunDate: "2026-12-13", ruleKind: "subscription" });
    const later = rule({ id: "later", nextRunDate: "2026-12-14", ruleKind: "subscription" });
    const cancel = rule({ id: "cancel", nextRunDate: "2026-12-28", ruleKind: "subscription", toCancel: true });
    const query = {
      year: 2026,
      month: 12,
      workspaceType: "personal" as const,
      filter: "all" as const,
      workspaceId: "ws-p",
      today: "2026-12-10",
      rules: [own, other, dueToday, soon, later, cancel],
      cards: [],
      agreements: [],
    };
    const month = board(query);
    const quiet = board({ ...query, today: undefined });
    expect(dayCell(quiet, "2026-12-01").tone).toBe("info");
    expect(dayCell(month, "2026-12-01").tone).toBe("danger");
    expect(dayCell(month, "2026-12-02").items).toEqual([]);
    expect(dayCell(month, "2026-12-10").tone).toBe("warning");
    expect(dayCell(month, "2026-12-13").tone).toBe("warning");
    expect(dayCell(month, "2026-12-14").tone).toBe("info");
    expect(dayCell(month, "2026-12-28").tone).toBe("danger");
    expect(code(buildMonthBoard({ ...query, today: "2026-02-31" }))).toBe("recurring_rule_rejected");
  });

  it("renders one schedule as ics and a stable gemini prompt (AC-12)", () => {
    const early: CalendarItem = {
      id: "early",
      date: "2026-12-05",
      tone: "info",
      family: "fixed",
      kind: "bill",
      title: "租金,二月;含税\\路",
      amountMinor: 42_4242,
      currency: "CNY",
      cycle: "monthly",
      intervalDays: null,
      remindDaysBefore: 3,
      accountId: "card-424242",
    };
    const custom: CalendarItem = {
      ...early,
      id: "custom",
      date: "2026-12-20",
      title: "A".repeat(80),
      cycle: "custom_days",
      intervalDays: 10,
      remindDaysBefore: 0,
      amountMinor: 10,
    };
    const items = [custom, early];
    const ics = renderIcs(items);
    const prompt = renderGeminiPrompt(items);
    expect(renderIcs(items)).toBe(ics);
    expect(renderGeminiPrompt(items)).toBe(prompt);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("PRODID:-//wisdom-km//FlowBook//CN");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("UID:early@flowbook");
    expect(ics).toContain("DTSTAMP:20261205T000000Z");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261205");
    expect(ics).toContain("SUMMARY:租金\\,二月\\;含税\\\\路");
    expect(ics).toContain("DESCRIPTION:金额：CNY 4242.42");
    expect(ics.indexOf("DESCRIPTION:金额：CNY 4242.42")).toBeLessThan(ics.indexOf("BEGIN:VALARM"));
    expect(ics).toContain("RRULE:FREQ=MONTHLY");
    expect(ics).toContain("RRULE:FREQ=DAILY;INTERVAL=10");
    expect(ics).toContain("BEGIN:VALARM");
    expect(ics).toContain("TRIGGER:-P3D");
    expect(ics).toContain("TRIGGER:PT0S");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("\r\n ");
    expect(prompt.indexOf("日期：2026-12-05")).toBeLessThan(prompt.indexOf("日期：2026-12-20"));
    expect(prompt).toContain("不要修改任何日期、金额、币种、周期或提前提醒天数。");
    expect(prompt).toContain("金额：CNY 4242.42");
    expect(prompt).not.toContain("金额：424242");
    expect(prompt).toContain("周期：custom_days:10");
    expect(prompt).toContain("币种：CNY");
    expect(prompt).toContain("提前提醒天数：3");
  });

  it("logs only channel and item_count (AC-12)", () => {
    const item: CalendarItem = {
      id: "secret",
      date: "2026-12-05",
      tone: "warning",
      family: "subscription",
      kind: "renewal",
      title: "商户哨兵",
      amountMinor: 424242,
      currency: "USD",
      cycle: "monthly",
      intervalDays: null,
      remindDaysBefore: 2,
      accountId: "card-424242",
    };
    const { ctx, lines } = capture(actor("owner", ["ws-p"]), "req-cal");
    const ics = must(exportCalendar(ctx, [item], "ics"));
    const prompt = must(exportCalendar(ctx, [item], "gemini_prompt"));
    expect(ics.itemCount).toBe(1);
    expect(prompt.text).toContain("金额：USD 4242.42");
    expect(prompt.text).not.toContain("金额：424242");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("calendar_export_done");
    expect(lines[0]).toContain("channel=ics");
    expect(lines[0]).toContain("item_count=1");
    expect(lines[1]).toContain("channel=gemini_prompt");
    expect(lines.join("\n")).not.toContain("424242");
    expect(lines.join("\n")).not.toContain("4242.42");
    expect(lines.join("\n")).not.toContain("商户哨兵");
    expect(lines.join("\n")).not.toContain("card-424242");
    expect(lines.join("\n")).not.toContain("金额");
    expect(lines.join("\n")).not.toContain("不要修改");
    const blank = exportCalendar({ ...ctx, requestId: "  " }, [item], "ics");
    expect(code(blank)).toBe("missing_request_id");
    expect(lines).toHaveLength(2);
  });
});
