import { describe, expect, it } from "vitest";
import {
  advanceNextRunDate,
  annualProjectedMinor,
  evaluateDueRules,
  monthlyEquivalentMinor,
  subscriptionsByAccount,
  type RecurringRule,
} from "../src/index";
import { code, must } from "./ledgerFixture";

function rule(overrides: Partial<RecurringRule> & Pick<RecurringRule, "id" | "billingCycle">): RecurringRule {
  return {
    workspaceId: "ws-p",
    name: overrides.id,
    ruleKind: "subscription",
    mode: "auto_post",
    intervalDays: null,
    accountId: "card-1",
    currency: "CNY",
    amountMinor: 1_000,
    nextRunDate: "2026-12-23",
    autoRenew: true,
    trialEndDate: null,
    toCancel: false,
    remindDaysBefore: 3,
    status: "active",
    lastActualAmountMinor: null,
    ...overrides,
  };
}

describe("recurring subscriptions", () => {
  it("projects five cycles with bigint monthly and annual amounts (AC-11)", () => {
    const weekly = rule({ id: "w", billingCycle: "weekly" });
    const monthly = rule({ id: "m", billingCycle: "monthly" });
    const quarterly = rule({ id: "q", billingCycle: "quarterly" });
    const yearly = rule({ id: "y", billingCycle: "yearly", amountMinor: 12_000 });
    const custom = rule({ id: "c", billingCycle: "custom_days", intervalDays: 10 });
    expect(must(annualProjectedMinor(weekly, "CNY"))).toBe(52_000);
    expect(must(monthlyEquivalentMinor(weekly, "CNY"))).toBe(4_333);
    expect(must(annualProjectedMinor(monthly, "CNY"))).toBe(12_000);
    expect(must(monthlyEquivalentMinor(monthly, "CNY"))).toBe(1_000);
    expect(must(annualProjectedMinor(quarterly, "CNY"))).toBe(4_000);
    expect(must(monthlyEquivalentMinor(quarterly, "CNY"))).toBe(333);
    expect(must(annualProjectedMinor(yearly, "CNY"))).toBe(12_000);
    expect(must(monthlyEquivalentMinor(yearly, "CNY"))).toBe(1_000);
    expect(must(annualProjectedMinor(custom, "CNY"))).toBe(36_500);
    expect(must(monthlyEquivalentMinor(custom, "CNY"))).toBe(3_042);
    const usd = rule({ id: "usd", billingCycle: "monthly", currency: "USD" });
    expect(must(monthlyEquivalentMinor(usd, "CNY", 7_200_000))).toBe(7_200);
    expect(must(annualProjectedMinor(usd, "CNY", 7_200_000))).toBe(86_400);
    expect(code(monthlyEquivalentMinor(rule({ id: "bad", billingCycle: "monthly", amountMinor: 0 }), "CNY"))).toBe(
      "non_positive_amount",
    );
  });

  it("advances month-end and leap dates without timezone drift (AC-11)", () => {
    expect(must(advanceNextRunDate("2026-01-31", "monthly", null, 31))).toBe("2026-02-28");
    expect(must(advanceNextRunDate("2026-02-28", "monthly", null, 31))).toBe("2026-03-31");
    expect(must(advanceNextRunDate("2024-01-31", "monthly", null, 31))).toBe("2024-02-29");
    expect(must(advanceNextRunDate("2024-02-29", "yearly", null, 29))).toBe("2025-02-28");
    expect(must(advanceNextRunDate("2026-01-31", "quarterly", null, 31))).toBe("2026-04-30");
    expect(must(advanceNextRunDate("2024-02-29", "weekly", null))).toBe("2024-03-07");
    expect(must(advanceNextRunDate("2026-01-25", "custom_days", 10))).toBe("2026-02-04");
    expect(must(advanceNextRunDate("2026-12-31", "custom_days", 1))).toBe("2027-01-01");
    expect(code(advanceNextRunDate("2026-02-31", "monthly", null))).toBe("recurring_rule_rejected");
    expect(code(advanceNextRunDate("2026-01-01", "custom_days", null))).toBe("recurring_rule_rejected");
  });

  it("separates auto post, floating draft, danger flags, and price increases (AC-11)", () => {
    const due = evaluateDueRules(
      [
        rule({ id: "post", billingCycle: "monthly", mode: "auto_post", nextRunDate: "2026-12-23" }),
        rule({ id: "draft", billingCycle: "monthly", mode: "floating_draft", nextRunDate: "2026-12-20" }),
        rule({ id: "later", billingCycle: "monthly", nextRunDate: "2026-12-24" }),
        rule({ id: "paused", billingCycle: "monthly", status: "paused", toCancel: true, nextRunDate: "2026-12-01" }),
        rule({ id: "trial", billingCycle: "monthly", nextRunDate: "2026-12-30", trialEndDate: "2026-12-25", remindDaysBefore: 3 }),
        rule({ id: "cancel", billingCycle: "monthly", toCancel: true, nextRunDate: "2026-12-28" }),
        rule({ id: "up", billingCycle: "monthly", amountMinor: 1_000, lastActualAmountMinor: 1_500 }),
        rule({ id: "flat", billingCycle: "monthly", amountMinor: 1_000, lastActualAmountMinor: 900 }),
      ],
      "2026-12-23",
    );
    const value = must(due);
    expect(value.actions.map((action) => `${action.ruleId}:${action.action}`)).toEqual([
      "post:auto_post",
      "draft:floating_draft",
      "up:auto_post",
      "flat:auto_post",
    ]);
    expect(value.alerts).toContainEqual({ ruleId: "trial", code: "trial_ending", tone: "danger" });
    expect(value.alerts).toContainEqual({ ruleId: "cancel", code: "to_cancel", tone: "danger" });
    expect(value.alerts).toContainEqual({ ruleId: "up", code: "price_increase", tone: "warning" });
    expect(value.alerts.some((alert) => alert.ruleId === "paused" || alert.ruleId === "flat" || alert.ruleId === "later")).toBe(
      false,
    );
  });

  it("lists active subscriptions on one card and sums their monthly equivalent (AC-11)", () => {
    const rules = [
      rule({ id: "month", billingCycle: "monthly", accountId: "card-1" }),
      rule({ id: "week", billingCycle: "weekly", accountId: "card-1" }),
      rule({ id: "paused", billingCycle: "monthly", accountId: "card-1", status: "paused" }),
      rule({ id: "bill", billingCycle: "monthly", accountId: "card-1", ruleKind: "bill" }),
      rule({ id: "other", billingCycle: "monthly", accountId: "card-2" }),
    ];
    const found = must(subscriptionsByAccount(rules, "card-1", "CNY"));
    expect(found.rules.map((item) => item.id)).toEqual(["month", "week"]);
    expect(found.monthlyTotalMinor).toBe(5_333);
  });
});
