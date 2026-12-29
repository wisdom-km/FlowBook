import { expect, it } from "vitest";
import { groupCalendarItems } from "../src/ui/model/personalCalendar";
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
