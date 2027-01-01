import { expect, it } from "vitest";
import { hasAssistantProposalEvidence } from "../src/composition/assistantProposalEvidence";

function supports(amountMinor: number, utterance: string, source: string, superseded?: string) {
  return hasAssistantProposalEvidence({ name: "ledger.simulate", arguments: { amountMinor } },
    utterance, source, new Map(), undefined, superseded);
}

it("independently recomputes colloquial and written yuan, jiao and fen", () => {
  expect(supports(1250, "演示花了十二块五的效果，别真记", "演示花了十二块五")).toBe(true);
  expect(supports(90205, "金额九百零二元五分", "九百零二元五分")).toBe(true);
  expect(supports(123456, "试算1,234元5角6分", "1,234元5角6分")).toBe(true);
  expect(supports(1255, "演示花了十二块五的效果", "十二块五")).toBe(false);
});

it("refuses fragments of decimal, colloquial, and ambiguous written amounts", () => {
  expect(supports(350, "预演花了三点五元的效果", "三点五元")).toBe(true);
  expect(supports(500, "预演花了三点五元的效果", "五元")).toBe(false);
  expect(supports(1256, "帮我演示支出十二块五毛六，别真扣", "十二块五毛六")).toBe(true);
  expect(supports(1250, "帮我演示支出十二块五毛六，别真扣", "十二块五")).toBe(false);
  expect(supports(1200, "演示十二块五六", "十二块")).toBe(false);
  expect(supports(1000200, "演示一万二元", "一万二元")).toBe(false);
  expect(supports(1000200, "演示一万零二元", "一万零二元")).toBe(true);
});

it("requires distinct earlier and final evidence for a single correction", () => {
  const text = "先按20元做演示，口误，应该是30元";
  expect(supports(3000, text, "应该是30元", "先按20元")).toBe(true);
  expect(supports(3000, text, "应该是30元")).toBe(false);
  expect(supports(2000, text, "先按20元", "应该是30元")).toBe(false);
  expect(supports(3000, "20元，30元和50元", "30元", "20元")).toBe(false);
});
