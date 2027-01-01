import { expect, it } from "vitest";
import { formatNumberOnly, stackAmounts } from "../src/ui/tokens/moneyFormat";

it("preserves cents and currency precision in dense, large and private summaries",()=>{
  expect(stackAmounts(360,1,"CNY",[28464,22816,0])).toBe(false);
  expect(stackAmounts(320,1.45,"CNY",[28464,22816,0])).toBe(true);
  expect(stackAmounts(412,1,"CNY",[98765432101234,1])).toBe(true);
  expect(formatNumberOnly(98765432101234,"CNY",false)).toBe("987,654,321,012.34");
  expect(formatNumberOnly(1,"HKD",false)).toBe("0.01");
  expect(formatNumberOnly(-1,"JPY",false)).toBe("-1");
  expect(formatNumberOnly(98765432101234,"CNY",true)).toBe("****");
});
