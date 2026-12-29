import { expect, it } from "vitest";
import { calendarCategories, groupCalendarItems, personalCalendarFilterColumns } from "../src/ui/model/personalCalendar";

it("fits six equal filters at typical width and balances constrained rows", () => {
  expect(personalCalendarFilterColumns(369, 1)).toBe(6);
  expect(personalCalendarFilterColumns(296, 1)).toBe(6);
  expect(personalCalendarFilterColumns(256, 1)).toBe(3);
  expect(personalCalendarFilterColumns(369, 2)).toBe(3);
});
it("keeps each actual category on a shared date and filters rows and dots together", () => {
  const items = [
    { title: "Reminder", category: "reminder" }, { title: "Subscription", category: "subscription" },
    { title: "Card due", category: "repayment" }, { title: "Loan", category: "loan" },
    { title: "Another card", category: "repayment" },
  ] as const;
  expect(groupCalendarItems(items, "all").categories).toEqual(["reminder", "subscription", "repayment", "loan"]);
  expect(groupCalendarItems(items, "repayment")).toEqual({ categories: ["repayment"], items: [items[2], items[4]] });
  expect(groupCalendarItems(items.slice(0, 3), "loan")).toEqual({ categories: [], items: [] });
});

it("deduplicates dots shared by a manual reminder and a business item without merging their records", () => {
  expect(calendarCategories(["reminder", "loan", "subscription"], ["subscription", "repayment"]))
    .toEqual(["reminder", "loan", "subscription", "repayment"]);
});
