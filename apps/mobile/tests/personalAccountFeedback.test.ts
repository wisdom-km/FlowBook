import { expect, it } from "vitest";
import { personalAccountSeed } from "../src/ui/model/personalAccountSeed";
it("prefills only the selected preset and never carries unsaved bank fields into valuation", () => {
  const hk = personalAccountSeed("bank", "CNY", { code: "za-bank", name: "众安银行", currency: "HKD", groupKind: "liquid" });
  expect(hk).toMatchObject({ name: "众安银行", currency: "HKD", presetCode: "za-bank" });
  expect(personalAccountSeed("valuation", "USD")).toEqual({
    name: "", currency: "USD", groupKind: "valuation", presetCode: null, last4: "", opening: "", net: true,
  });
});
