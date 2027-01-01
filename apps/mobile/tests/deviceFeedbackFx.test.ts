import { domainError, err, ok, type AiGatewayPort, type FxRatePort } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";

const quote: FxRatePort = {
  async getRate(query) {
    return ok({ ...query, source: "fixture", isFallback: false, rateE6: query.baseCurrency === "USD" ? 7020000 : 900000 });
  },
};

function gateway(card: Record<string, unknown>): AiGatewayPort {
  return {
    async streamChat(request) {
      return ok({ text: JSON.stringify({ say: "请核对", draftCards: [card] }), finishReason: "stop",
        reasoningChars: 0, outChars: 1, inChars: 1, durationMs: 1, httpStatus: 200, model: "fixture", gear: request.gear, truncated: false });
    },
    async extractVision() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
  };
}

const fullCard = { title: "Grok", amountMinor: 3000, currency: "USD", txDate: "2026-12-26", direction: "expense", accountHint: "众安银行" };

function addZa(controller: ReturnType<typeof openEnv>["controller"], last4 = "1234") {
  expect(controller.createAccountFromPicker({ name: "ZA Bank", last4, currency: "HKD", groupKind: "liquid",
    openingBalanceText: "0", includeInNetWorth: true, presetCode: "za-bank" }).ok).toBe(true);
}

async function draftFor(controller: ReturnType<typeof openEnv>["controller"], text: string) {
  const reply = await controller.sendMessage(text);
  if (!("cards" in reply)) throw new Error("assistant unavailable");
  const cardId = reply.cards[0]?.id ?? "";
  const draft = controller.suggestion(cardId);
  if (!draft) throw new Error("missing editable card");
  return { ...draft, cardId };
}

it.each([
  ["今天支出30$，订阅grok使用众安银行支付港币的，请你记录到流水里", fullCard],
  ["今天支出30美金，订阅Grok使用ZA Bank支付港币，请记到流水", { title: "Grok", amountMinor: 3000, currency: "USD" }],
  ["今天支出30美元，订阅Grok使用众安银行支付港币，请记到流水", { title: "Grok" }],
])("retains original USD and selects the uniquely stated HKD account for %s", async (text, card) => {
  const {controller} = openEnv(gateway(card), { fx: quote });
  boot(controller);
  addZa(controller);
  const draft = await draftFor(controller, text);
  expect(draft).toMatchObject({ amountMinor: 3000, currency: "USD", paymentCurrency: "HKD", txDate: "2026-12-26", direction: "expense" });
  expect(draft.paymentAccountId).toBe(controller.accountChoices().find(account => account.name === "ZA Bank")?.id);
  expect(draft.categoryAccountId).toBe(controller.accountChoices().find(account => account.name === "日常支出")?.id);
});

it("asks for account selection and does not post a cross-currency draft on another book", async () => {
  const {controller} = openEnv(gateway(fullCard), { fx: quote });
  const {companyId} = boot(controller);
  addZa(controller);
  addZa(controller, "5678");
  const draft = await draftFor(controller, "今天支出30美元，订阅Grok使用众安银行支付港币，请记到流水");
  expect(draft.paymentAccountId).toBe("");
  switchTo(controller, companyId);
  expect(controller.confirmInvoice(draft)).toMatchObject({ posted: false, reasonCode: "workspace_mismatch" });
});

it.each([
  "今天用众安银行港币卡支付了30美元订阅Grok，帮我记账",
  "今天订阅Grok 30美金，用ZA Bank扣了港币，记录到流水",
])("recognizes completed foreign payment in %s", async text => {
  const {controller} = openEnv(gateway({ title: "Grok" }));
  boot(controller);
  addZa(controller);
  expect(await draftFor(controller, text)).toMatchObject({ currency: "USD", paymentCurrency: "HKD", amountMinor: 3000 });
});

it("does not substitute a different account for an explicit card suffix", async () => {
  const {controller} = openEnv(gateway(fullCard));
  boot(controller);
  addZa(controller);
  const draft = await draftFor(controller, "今天支出30美元，使用众安银行尾号9999支付港币，请记账");
  expect(draft.paymentAccountId).toBe("");
});

it("posts one balanced estimate, preserves original and settled amounts, and restores the native balance on reversal", async () => {
  const {controller} = openEnv(gateway(fullCard), { fx: quote });
  boot(controller);
  addZa(controller);
  const draft = await draftFor(controller, "今天支出30美元，使用众安银行支付港币，请记账");
  expect(controller.confirmInvoice({ ...draft, useFxEstimate: true }).posted).toBe(false);
  expect(await controller.quoteInvoiceSettlement(draft)).toMatchObject({ settledMinor: 23400, bookMinor: 21060, date: "2026-12-26" });
  expect(controller.confirmInvoice({ ...draft, useFxEstimate: true }).posted).toBe(true);
  expect(controller.confirmInvoice({ ...draft, useFxEstimate: true }).reasonCode).toBe("already_confirmed");
  const flow = controller.searchLedger("", "expense");
  if (!flow.ok) throw new Error(flow.message);
  expect(flow.days[0]).toMatchObject({ expenseMinor: 21060, rows: [{
    currency: "HKD", amountMinor: 23400, baseMinor: 21060, pricing: { originalCurrency: "USD", originalMinor: 3000, estimated: true },
  }] });
  const id = flow.days[0]?.rows[0]?.entryId ?? "";
  const detail = controller.entryDetail(id);
  if (!detail.ok) throw new Error(detail.message);
  expect(detail.lines).toEqual(expect.arrayContaining([
    expect.objectContaining({ currency: "HKD", amountMinor: 23400, direction: "credit", baseMinor: 21060 }),
    expect.objectContaining({ currency: "CNY", amountMinor: 21060, direction: "debit", baseMinor: 21060 }),
  ]));
  expect(controller.voidEntry(id).posted).toBe(true);
  const revised = controller.searchLedger("", "all");
  if (!revised.ok) throw new Error(revised.message);
  expect(revised.days[0]?.expenseMinor).toBe(0);
});

it("requires manual book amount when no quote exists and prioritizes stated actual settlement", async () => {
  const {controller} = openEnv(gateway(fullCard));
  boot(controller);
  addZa(controller);
  const draft = await draftFor(controller, "今天支出30美元，使用众安银行实际扣了235.60港元，请记账");
  expect(draft.settledAmountMinor).toBe(23560);
  expect(await controller.quoteInvoiceSettlement(draft)).toBeNull();
  expect(controller.confirmInvoice(draft).reasonCode).toBe("settlement_book_amount_required");
  expect(controller.confirmInvoice({ ...draft, bookAmountMinor: 21204 }).posted).toBe(true);
  const stream = controller.searchLedger("", "expense");
  if (!stream.ok) throw new Error(stream.message);
  expect(stream.days[0]?.rows[0]).toMatchObject({ amountMinor: 23560, baseMinor: 21204, pricing: { estimated: false } });
});

it("supports a stated EUR price and HKD payment without model rate fields", async () => {
  const {controller} = openEnv(gateway({title: "工具"}));
  boot(controller);
  addZa(controller);
  const draft = await draftFor(controller, "今天支出5欧元，使用众安银行支付港币，帮我记账");
  expect(draft).toMatchObject({ currency: "EUR", paymentCurrency: "HKD", amountMinor: 500 });
});

it("uses locally explicit USD and HKD fields when the model substitutes an inferred settlement price", async () => {
  const {controller} = openEnv(gateway({ ...fullCard, currency: "HKD", amountMinor: 23400 }));
  boot(controller);
  addZa(controller);
  const reply = await controller.sendMessage("今天支出30美元，使用众安银行支付港币，请记账");
  expect(reply).toMatchObject({ text: expect.stringContaining("模型建议与原文不一致") });
  if (!("cards" in reply)) throw new Error("no reply");
  expect(controller.suggestion(reply.cards[0]?.id ?? "")).toMatchObject({
    currency: "USD", amountMinor: 3000, paymentCurrency: "HKD", settledAmountMinor: undefined,
  });
});

it.each([
  "今天我支付的是30美金，但用众安银行港卡支付的是港币，帮我记账",
  "今天订阅Grok 30美元，众安银行用港币扣款，帮我记录到流水",
])("resolves colloquial completed payment without model fields: %s", async text => {
  const {controller} = openEnv(gateway({ title: "Grok" }));
  boot(controller);
  addZa(controller);
  expect(await draftFor(controller, text)).toMatchObject({ currency: "USD", paymentCurrency: "HKD", amountMinor: 3000 });
});

it.each([
  "今天订阅Grok 30美元，众安银行用港币未扣款，先别记账",
  "今天订阅Grok 30美元，众安银行将用港币扣款，帮我记录到流水",
  "如果订阅Grok 30美元，众安银行用港币扣款多少钱，先别记账",
])("does not create an editable expense from a pending or hypothetical payment: %s", async text => {
  const {controller} = openEnv(gateway(fullCard));
  boot(controller);
  addZa(controller);
  const reply = await controller.sendMessage(text);
  expect(reply).toMatchObject({ cards: [] });
});
