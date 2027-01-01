import { monthlyEquivalentMinor } from "@flowbook/core";
import { expect, it, vi } from "vitest";
import { must, mustPost, openBooks, rule, yes } from "./dailyBooksFixture";

it.each([
  ["Asia/Shanghai", "2026-12-31T16:30:00.000Z", "2027-01-01", "2026-12"],
  ["America/Los_Angeles", "2027-01-01T01:00:00.000Z", "2026-12-31", "2027-01"],
])("uses the personal device day and trial boundary in %s, while preserving the company period", (zone, instant, day, companyPeriod) => {
  vi.stubEnv("TZ", zone);
  try {
    const { store, actor, controller } = openBooks(instant);
    const previousDay = new Date(new Date(day + "T00:00:00Z").valueOf() - 86_400_000).toISOString().slice(0, 10);
    must(store.saveRecurringRule(actor, rule({ id: "ends-today", name: "本地到期", amountMinor: 2000,
      trialEndDate: day, nextRunDate: day, remindDaysBefore: 0 })));
    must(store.saveRecurringRule(actor, rule({ id: "ended", name: "上日到期", amountMinor: 2000,
      trialEndDate: previousDay, nextRunDate: previousDay, remindDaysBefore: 0 })));
    const hub = controller.personalHub();
    yes(hub);
    expect(hub.today).toBe(day);
    expect(hub.selection).toMatchObject({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) });
    expect(hub.subscriptions.find(item => item.id === "ends-today")?.trialEnding).toBe(true);
    expect(hub.subscriptions.find(item => item.id === "ended")?.trialEnding).toBe(false);
    expect(must(store.listEntries(actor, "ws-p"))).toEqual([]);
    yes(controller.requestSwitch("ws-c"));
    yes(controller.confirmSwitch());
    expect(controller.companyHub()).toMatchObject({ ok: true, period: companyPeriod });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("keeps a foreign subscription's planned original charge visible and labels both personal totals as estimated", () => {
  const { store, actor, controller } = openBooks();
  const foreign = rule({ id: "usd-plan", name: "外币订阅", amountMinor: 10000, currency: "USD" });
  const local = rule({ id: "local-plan", name: "本币订阅", amountMinor: 1200 });
  must(store.saveRecurringRule(actor, foreign));
  must(store.saveRecurringRule(actor, local));
  const hub = controller.personalHub();
  yes(hub);
  expect(hub.subscriptionEstimate).toBe(true);
  expect(hub.subscriptions.find(item => item.id === foreign.id)).toMatchObject({
    monthlyMinor: must(monthlyEquivalentMinor(foreign, "CNY")),
    originalCharge: { amountMinor: 10000, currency: "USD" },
  });
  expect(hub.subscriptions.find(item => item.id === local.id)).not.toHaveProperty("originalCharge");
  const detail = controller.accountDetail("cash");
  yes(detail);
  expect(detail.subscriptionEstimate).toBe(true);
  expect(detail.subscriptions.find(item => item.id === foreign.id)).toMatchObject({ originalCharge: { amountMinor: 10000, currency: "USD" } });
  expect(must(store.listEntries(actor, "ws-p"))).toEqual([]);
});


it("uses the local day for new personal calibrations and loan actions without changing existing entries", () => {
  vi.stubEnv("TZ", "Asia/Shanghai");
  try {
    const { store, actor, controller } = openBooks("2026-12-31T16:30:00Z");
    mustPost(controller.postEntryForm({
      kind: "lending", description: "测试借款", txDate: "2026-12-15", amountText: "100.00",
      paymentAccountId: "cash", otherAccountId: "recv",
    }));
    const original = must(store.listEntries(actor, "ws-p")).find(row => row.description === "测试借款");
    if (!original) throw new Error("missing fixture loan");
    mustPost(controller.calibrateAccount({ accountId: "cash", amountText: "5000.00" }));
    mustPost(controller.repayLoan({ entryId: original.id, amountText: "40.00", cashAccountId: "cash" }));
    mustPost(controller.writeOffLoan({ entryId: original.id, amountText: "60.00" }));
    const all = must(store.listEntries(actor, "ws-p"));
    expect(all.find(row => row.id === original.id)).toMatchObject({ txDate: "2026-12-15", accrualPeriod: "2026-12" });
    const newEntries = all.filter(row => row.id !== original.id);
    expect(newEntries).toHaveLength(3);
    expect(newEntries).toEqual(newEntries.map(() => expect.objectContaining({ txDate: "2027-01-01", accrualPeriod: "2027-01" })));
    yes(controller.requestSwitch("ws-c"));
    yes(controller.confirmSwitch());
    mustPost(controller.calibrateAccount({ accountId: "co-cash", amountText: "10000.00" }));
    expect(must(store.listEntries(actor, "ws-c"))).toMatchObject([{ txDate: "2026-12-31", accrualPeriod: "2026-12" }]);
  } finally {
    vi.unstubAllEnvs();
  }
});
