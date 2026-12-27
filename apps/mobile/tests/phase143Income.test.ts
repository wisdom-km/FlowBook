import { domainError, err, ok, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, netWorth, openEnv, photo, switchTo } from "./phase14ScanFixture";

function gateway(card: Record<string, unknown>, vision: Record<string, unknown> = {}): AiGatewayPort {
  return {
    async streamChat(request) {
      return ok({ text: JSON.stringify({ say: "请核对", draftCards: [card] }), finishReason: "stop",
        reasoningChars: 0, outChars: 1, inChars: 1, durationMs: 1, httpStatus: 200, model: "fixture", gear: request.gear, truncated: false });
    },
    async extractVision() { return ok({ rawText: JSON.stringify(vision) }); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
  };
}
const income = { title: "咨询费", amountMinor: 5000, currency: "CNY", txDate: "2026-11-08", direction: "income", accountHint: "农行1234" };
function cash(controller: ReturnType<typeof openEnv>["controller"]) {
  return controller.createAccountFromPicker({ name: "农行", last4: "1234", currency: "CNY", groupKind: "liquid",
    openingBalanceText: "0", includeInNetWorth: true, presetCode: null });
}
it("books a dated text receipt once using the explicit account and income direction", async () => {
  const {controller} = openEnv(gateway(income));
  const {personalId,companyId}=boot(controller);
  expect(cash(controller).ok).toBe(true);
  const message=await controller.sendMessage("2026-11-08 农行1234收到50元咨询费");
  if (!("cards" in message)) throw new Error("no reply");
  const cardId=message.cards[0]?.id ?? "";
  const draft=controller.suggestion(cardId);
  expect(draft).toMatchObject({ txDate:"2026-11-08", direction:"income", currency:"CNY" });
  if(!draft) throw new Error("no draft");
  switchTo(controller,companyId);
  expect(controller.confirmInvoice({...draft,cardId}).posted).toBe(false);
  switchTo(controller,personalId);
  expect(controller.confirmInvoice({...draft,cardId}).posted).toBe(true);
  expect(controller.confirmInvoice({...draft,cardId}).posted).toBe(false);
  expect(await netWorth(controller)).toBe(5000);
});
it("rejects an expense suggestion for received salary from text",async()=>{
  const {controller}=openEnv(gateway({...income,direction:"expense",title:"工资",accountHint:null}));
  boot(controller);
  await controller.sendMessage("2026-11-08 农行收到工资50元");
  expect(controller.pendingCount()).toBe(0);
});
it("preserves bank screenshot credit as income and never guesses an ambiguous bank account",async()=>{
  const {controller}=openEnv(gateway({}, {...income, merchant:"咨询费", categoryHint:"日常收入", docType:"bank_slip"}));
  boot(controller);
  const result=await controller.scanReceiptPhotos([photo()]);
  if (!result.ok) throw new Error(result.message);
  const id=result.cardIds[0] ?? "";
  expect(controller.suggestion(id)).toMatchObject({direction:"income",txDate:"2026-11-08"});
  expect(controller.confirmBatchCards([id]).posted).toBe(false);
  expect(await netWorth(controller)).toBe(0);
});

it.each([
  ["我微信零钱这个月10号的工资是50块钱", { ...income, direction:"expense", txDate:"2026-12-10" }],
  ["12月10日微信零钱收到咨询费50元", { ...income, txDate:"2026-12-26" }],
])("refuses to contradict %s", async (request, card) => {
  const {controller}=openEnv(gateway(card));
  boot(controller);
  await controller.sendMessage(request);
  expect(controller.pendingCount()).toBe(0);
});
it("blocks a bank slip without direction", async () => {
  const {controller}=openEnv(gateway({}, {...income, direction:null, merchant:"款项", categoryHint:"未知", docType:"bank_slip"}));
  boot(controller);
  expect((await controller.scanReceiptPhotos([photo()])).ok).toBe(false);
});

it("does not treat stated company payroll as income",async()=>{
  const {controller}=openEnv(gateway({...income,title:"公司工资"}));
  const {companyId}=boot(controller);
  switchTo(controller,companyId);
  await controller.sendMessage("2026-11-08 公司发工资50元");
  expect(controller.pendingCount()).toBe(0);
});

it("can fill a missing account without overwriting preselected accounts", async () => {
  const {controller} = openEnv(gateway({}));
  boot(controller);
  expect(cash(controller).ok).toBe(true);
  const choices = controller.accountChoices();
  const existing = choices.find(account => account.name === "农行")?.id ?? "";
  const fallback = choices.find(account => account.includeInNetWorth && account.id !== existing)?.id ?? "";
  const category = choices.find(account => account.name === "日常支出")?.id ?? "";
  expect(existing).not.toBe("");
  expect(fallback).not.toBe("");
  expect(controller.stageDraftCards(["existing","missing"].map(id => ({
    id, title:id, amountMinor:10, workspaceType:"personal", paymentAccountId:id === "existing" ? existing : "",
    categoryAccountId:category,
  }))).ok).toBe(true);
  const result = controller.confirmBatchCards(["existing","missing"], {paymentAccountId:fallback,fillMissingPaymentOnly:true});
  expect(result.posted).toBe(true);
  expect(await netWorth(controller)).toBe(-20);
});
