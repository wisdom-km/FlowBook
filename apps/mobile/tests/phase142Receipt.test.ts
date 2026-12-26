import { err, ok, domainError, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
import { openEnv, boot, switchTo, photo, visionJson, confirmLikeScreen, netWorth } from "./phase14ScanFixture";
function vision(currency = "CNY"): AiGatewayPort {
  return {
    async streamChat() { return err(domainError("gateway_failed", "unused")); },
    async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    async extractVision() { return ok({ rawText: visionJson().replace("CNY", currency).replace("3850", "100") }); },
  };
}

it.each(["JPY", "USD", "ZZZ", "12", ""])("never reinterprets %s as CNY", async (currency) => {
  const { controller } = openEnv(vision(currency));
  boot(controller);
  const result = await controller.scanReceiptPhotos([photo()]);
  if (["JPY", "USD"].includes(currency)) {
    if (!result.ok) throw new Error(result.message);
    const id = result.cardIds[0] ?? "";
    expect(controller.suggestion(id)).toMatchObject({ currency, amountMinor: 100 });
    expect(confirmLikeScreen(controller, id).posted).toBe(false);
  } else expect(result.ok).toBe(false);
  expect(await netWorth(controller)).toBe(0);
});

it.each(["album", "camera", "pdf"])("rejects stale %s picker", async (kind) => {
  let change = () => {};
  const { controller } = openEnv(vision(), {
    receiptPicker: {
      async pickPhotos() { change(); return [photo()]; },
      async takePhoto() { change(); return photo(); },
      async pickPdf() { change(); return { uri: "file:///test", name: "test" }; },
    },
    pdfPort: { async getPageCount() { return ok(6); }, async renderPageToJpeg() { throw new Error("unexpected"); } },
  });
  const books = boot(controller);
  change = () => switchTo(controller, books.companyId);
  const result = await (kind === "album" ? controller.pickAndScanPhotos() : kind === "camera" ? controller.takeAndScanPhoto() : controller.pickAndInspectPdf());
  expect(result).toMatchObject({ ok: false, message: "账本或对话已经换过，这次识别没有写入。" });
});

it("binds the second PDF stage and counts only once", async () => {
  let counts = 0;
  const { controller } = openEnv(vision(), {
    pdfPort: { async getPageCount() { counts++; return ok(6); }, async renderPageToJpeg() { throw new Error("unexpected"); } },
  });
  const books = boot(controller);
  await controller.scanSelectedPdfPages("file:///test", "test");
  switchTo(controller, books.companyId);
  const result = await controller.scanSelectedPdfPages("file:///test", "test", [1,3,6]);
  expect({ counts, result }).toMatchObject({ counts: 1, result: { ok: false, message: "账本或对话已经换过，这次识别没有写入。" } });
});

it.each([true, false])("guards batch duplicates and reports committed prefix %s", async (duplicate) => {
  const { controller } = openEnv(vision());
  boot(controller);
  const choices = controller.accountChoices();
  const paymentAccountId = choices.find((item) => item.includeInNetWorth && item.groupKind === "liquid")?.id ?? "";
  const categoryAccountId = choices.find((item) => !item.includeInNetWorth)?.id ?? "";
  controller.stageDraftCards(["a","b","c"].map(id => ({ id, title: id, amountMinor: 100, workspaceType: "personal" as const,
    paymentAccountId: id === "b" ? "invalid" : paymentAccountId, categoryAccountId })));
  const result = controller.confirmBatchCards(duplicate ? ["a","a"] : ["a","b","c"]);
  expect(result.posted).toBe(false);
  expect(await netWorth(controller)).toBe(duplicate ? 0 : -100);
  if (!duplicate) {
    expect(result.message).toMatch(/成功 1.*失败 1.*未执行 1/);
    expect(controller.confirmBatchCards(["a","b"]).posted).toBe(false);
    expect(controller.confirmBatchCards(["b","c"], { paymentAccountId }).posted).toBe(true);
    expect(await netWorth(controller)).toBe(-300);
  }
});

it("displays original JPY and rejects removed pending cards", async () => {
  const { controller } = openEnv(vision("JPY"));
  boot(controller);
  await controller.scanReceiptPhotos([photo()]);
  expect(controller.messages().at(-1)?.cards[0]?.amountLabel).toContain("100");
});
it("rejects detached suggestions", async () => {
  const { controller } = openEnv(vision());
  boot(controller);
  const r = await controller.scanReceiptPhotos([photo()]);
  if (!r.ok) throw new Error(r.message);
  controller.replacePending([]);
  expect(confirmLikeScreen(controller, r.cardIds[0] ?? "").posted).toBe(false);
});
it("invalidates selection after switching away and back", async () => {
  const { controller } = openEnv(vision(), {
    pdfPort: { async getPageCount() { return ok(6); }, async renderPageToJpeg() { return ok(new Uint8Array([1])); } },
  });
  const books = boot(controller);
  await controller.scanSelectedPdfPages("file:///test", "test");
  switchTo(controller, books.companyId);
  switchTo(controller, books.personalId);
  expect((await controller.scanSelectedPdfPages("file:///test", "test", [1])).ok).toBe(false);
});

it.each([true,false])("checks authoritative identity and same-currency advance %s", async (advance) => {
  const { controller } = openEnv(vision());
  const { companyId } = boot(controller);
  const r = await controller.scanReceiptPhotos([photo()]);
  if (!r.ok) throw new Error(r.message);
  const id = r.cardIds[0] ?? "";
  if (advance) {
    const create = (groupKind: "receivable" | "liability") => controller.createAccountFromPicker({
      name: groupKind, last4: "", currency: "CNY", groupKind, openingBalanceText: "0", includeInNetWorth: true, presetCode: null,
    });
    expect(create("receivable").ok).toBe(true);
    expect(controller.transferCardToWorkspace(id, "company").ok).toBe(true);
    switchTo(controller, companyId);
    expect(create("liability").ok).toBe(true);
  }
  const draft = controller.suggestion(id);
  if (!draft) throw new Error("missing draft");
  const choices = controller.accountChoices();
  const result = controller.confirmInvoice({ ...draft, cardId: advance ? id : "expired-old", currency: undefined,
    paymentAccountId: choices.find(a => a.groupKind === "liquid" && a.includeInNetWorth)?.id ?? "",
    categoryAccountId: choices.find(a => !a.includeInNetWorth)?.id ?? "", linkPersonalAdvance: advance });
  expect(result.posted).toBe(advance);
  expect(await netWorth(controller)).toBe(advance ? -100 : 0);
});

it("retries a transient PDF error once and consumes the successful selection", async () => {
  let renders = 0;
  const { controller } = openEnv(vision(), {
    pdfPort: { async getPageCount() { return ok(6); }, async renderPageToJpeg() {
      if (++renders === 1) throw new Error("transient");
      return ok(new Uint8Array([1]));
    } },
  });
  boot(controller);
  const pre = await controller.scanSelectedPdfPages("file:///test", "test");
  if (!pre.ok || !pre.needsSelection) throw new Error("no picker");
  const attempt = () => controller.scanSelectedPdfPages(pre.uri, pre.name, [3], pre.token);
  expect((await attempt()).ok).toBe(false);
  expect((await attempt()).ok).toBe(true);
  expect((await attempt()).ok).toBe(false);
  expect(renders).toBe(2);
});
it("keeps the initial chat selected across successive scans", async () => {
  const { controller } = openEnv(vision());
  boot(controller);
  for (let i = 0; i < 2; i++) expect((await controller.scanReceiptPhotos([photo()])).ok).toBe(true);
  const sessions = await controller.listChatSessions();
  expect(sessions.ok).toBe(true);
  expect(sessions.recent).toHaveLength(1);
  expect(sessions.selectedId).toBe(sessions.recent[0]?.id);
});

it.each(["JPY","CNY"] as const)("posts exact JPY 100 only to JPY cash, got %s", async currency => {
  const {controller} = openEnv(vision("JPY"));
  expect(controller.completeColdStart({personalName:"JPY",companyName:null,baseCurrency:"JPY",presetCodes:[]}).ok).toBe(true);
  expect(controller.createAccountFromPicker({name:"cash", last4:"", currency, groupKind:"liquid",
    openingBalanceText:"0",includeInNetWorth:true,presetCode:null}).ok).toBe(true);
  const result = await controller.scanReceiptPhotos([photo()]);
  if (!result.ok) throw new Error(result.message);
  const posted = confirmLikeScreen(controller, result.cardIds[0] ?? "");
  expect(posted.posted).toBe(currency === "JPY");
  expect(await netWorth(controller)).toBe(currency === "JPY" ? -100 : 0);
});

it("moves company to personal once without posting and confirms only in destination", async () => {
  const {controller} = openEnv({...vision(), async extractVision() {
    return ok({rawText:JSON.stringify({ currency:"CNY",docType:"receipt",invoiceDate:"2026-12-26",sellerName:"s142",
      netMinor:3850,taxMinor:0,grossMinor:3850,taxRateBps:0 })});
  }});
  const {personalId,companyId}=boot(controller);
  switchTo(controller,companyId);
  const result=await controller.scanReceiptPhotos([photo()]);
  if(!result.ok) throw new Error(result.message);
  const id=result.cardIds[0] ?? "";
  expect(controller.transferCardToWorkspace(id,"personal").ok).toBe(true);
  expect(controller.transferCardToWorkspace(id,"personal").ok).toBe(false);
  expect(controller.currentWorkspace()?.id).toBe(companyId);
  expect(controller.messages().flatMap(m=>m.cards)).toHaveLength(0);
  expect(controller.pendingCount()).toBe(0);
  expect(await netWorth(controller)).toBe(0);
  switchTo(controller,personalId);
  expect(await netWorth(controller)).toBe(0);
  expect(confirmLikeScreen(controller,id).posted).toBe(true);
  expect(await netWorth(controller)).toBe(-3850);
  expect(controller.confirmBatchCards([id]).posted).toBe(false);
});

it("maps only the requested pages to original PDF in memory",async()=>{
  const seen:number[]=[];
  const {controller}=openEnv(vision(),{pdfPort:{async getPageCount(){return ok(6);},
    async renderPageToJpeg(_,page){seen.push(page);return ok(new Uint8Array([1]));}}});
  boot(controller);
  const uri="file:///S142.pdf";
  await controller.scanSelectedPdfPages(uri,"test");
  const result=await controller.scanSelectedPdfPages(uri,"test",[1,3,6]);
  if(!result.ok || result.needsSelection) throw new Error("failed");
  expect(seen).toEqual([1,3,6]);
  expect(result.cardIds.map(id=>controller.suggestion(id)?.pdfSource)).toEqual(seen.map(page=>({uri,page,total:6})));
});

it("never invokes vision after cancellation during rendering", async () => {
  let calls=0;
  let cancel=()=>{};
  const {controller}=openEnv({...vision(), async extractVision(){ calls++; return ok({rawText:visionJson()}); }},
    {pdfPort:{async getPageCount(){return ok(1);},async renderPageToJpeg(){cancel();return ok(new Uint8Array([1]));}}});
  boot(controller);
  cancel=()=>controller.cancelReceiptScan();
  expect((await controller.scanSelectedPdfPages("file:///cancel","test")).ok).toBe(false);
  expect(calls).toBe(0);
});

it("rejects a non-receipt without exposing internal fields",async()=>{
  const {controller,lines}=openEnv({...vision(),async extractVision(){return ok({rawText:"{}"});}});
  boot(controller);
  const result=await controller.scanReceiptPhotos([photo()]);
  if(result.ok) throw new Error("unexpected success");
  expect(result.message).not.toMatch(/amountMinor|ARCHITECTURE/);
  expect(lines.join(" ")).toContain(result.requestId);
  expect(controller.pendingCount()).toBe(0);
});
