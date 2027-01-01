import { manualDescription } from "../src/composition/manualEntryChoices";
import { expect, it } from "vitest";
import { account, DAY, must, mustPost, openBooks, rule } from "./dailyBooksFixture";

const form={kind:"expense" as const, description:"Review", txDate:DAY,
  amountText:"100.00",paymentAccountId:"cash",otherAccountId:"spend"};

it("protects an expense with an active refund",()=>{
  const {store,actor,controller:c}=openBooks();
  mustPost(c.postEntryForm(form));
  const id=must(store.listEntries(actor,"ws-p"))[0]!.id;
  mustPost(c.refundEntry({entryId:id,amountText:"80.00"}));
  const before=c.accountDetail("cash");
  expect(c.voidEntry(id).posted).toBe(false);
  expect(c.accountDetail("cash")).toEqual(before);
  expect(must(store.listEntries(actor,"ws-p"))).toHaveLength(2);
});

it("rejects an unsafe running total before committing",()=>{
  const {store,actor,controller:c}=openBooks();
  expect(c.postEntryForm({...form,kind:"income",amountText:"90071992547409.90"}).posted).toBe(false);
  expect(must(store.listEntries(actor,"ws-p"))).toHaveLength(0);
});

it("allocates two partial base refunds without changing foreign minor units",()=>{
  const {store,actor,controller:c}=openBooks();
  mustPost(c.postEntryForm({...form,otherAccountId:"jpy-spend",amountText:"1000",settledText:"50.00"}));
  const id=must(store.listEntries(actor,"ws-p"))[0]!.id;
  for(const balanceMinor of [500,0]){
    mustPost(c.refundEntry({entryId:id,amountText:"25.00"}));
    expect(c.accountDetail("jpy-spend")).toMatchObject({balanceMinor});
  }
  expect(c.refundEntry({entryId:id,amountText:"0.01"}).posted).toBe(false);
  expect(c.accountDetail("cash")).toMatchObject({balanceMinor:500000});
});

it("enforces the native refund ceiling even when two values convert to the same cent",()=>{
  const {store,actor,controller:c}=openBooks();
  for(const id of ["hkd1","hkd2"]) must(store.createAccount(actor,account({
    id,name:id,workspaceId:"ws-p",currency:"HKD",groupKind:"liquid",
    includeInNetWorth:id==="hkd1",openingBalanceMinor:id==="hkd1"?10000:0,
  })));
  mustPost(c.postEntryForm({...form,paymentAccountId:"hkd1",otherAccountId:"hkd2",amountText:"0.06"}));
  const entryId=must(store.listEntries(actor,"ws-p"))[0]!.id;
  expect(c.refundEntry({entryId,amountText:"0.07"}).posted).toBe(false);
  mustPost(c.refundEntry({entryId,amountText:"0.06"}));
  expect(c.accountDetail("hkd1")).toMatchObject({balanceMinor:10000});
});

it("preserves the final cent when the invoice has a coarser unit",()=>{
  const {store,actor,controller:c}=openBooks();
  mustPost(c.postEntryForm({...form,otherAccountId:"jpy-spend",amountText:"1000",settledText:"50.00"}));
  const entryId=must(store.listEntries(actor,"ws-p"))[0]!.id;
  mustPost(c.refundEntry({entryId,amountText:"49.99"}));
  expect(c.accountDetail("jpy-spend")).toMatchObject({balanceMinor:1});
  mustPost(c.refundEntry({entryId,amountText:"0.01"}));
  expect(c.accountDetail("jpy-spend")).toMatchObject({balanceMinor:0});
  expect(c.accountDetail("cash")).toMatchObject({balanceMinor:500000});
});

it("AC-11 mobile due subscriptions stay visible and never post or draft on restarting",()=>{
  const {store,actor,restartController}=openBooks();
  for(const mode of ["auto_post","floating_draft"] as const)
    must(store.saveRecurringRule(actor,rule({id:mode,name:mode,mode,amountMinor:1500,nextRunDate:DAY})));
  const c=restartController();
  expect(c.setCalendarFilter("subscription")).toBe(true);
  const board=c.calendar();
  if(!board.ok)throw Error(board.message);
  expect(board.cells.find(cell=>cell.date===DAY)?.marked).toBe(true);
  expect(c.personalHub()).toMatchObject({subscriptions:[expect.anything(),expect.anything()]});
  expect(must(store.listEntries(actor,"ws-p"))).toHaveLength(0);
  expect(c.pendingCount()).toBe(0);
});

it("does not carry a hidden meal chip into transfer or debt descriptions", () => {
  expect(manualDescription("transfer", "", "餐饮")).toBe("转账");
  expect(manualDescription("borrowing", " ", "工资")).toBe("借入");
  expect(manualDescription("lending", "", "工资")).toBe("借出");
  expect(manualDescription("expense", "", "餐饮")).toBe("餐饮");
  expect(manualDescription("transfer", "还花呗", "餐饮")).toBe("还花呗");
});

it("only offers a refund on an expense, never on a transfer", () => {
  const {store, actor, controller:c} = openBooks();
  mustPost(c.postEntryForm(form));
  mustPost(c.postEntryForm({...form,kind:"transfer",otherAccountId:"card2",description:"转账"}));
  const entries = must(store.listEntries(actor,"ws-p"));
  expect(entries).toHaveLength(2);
  for (const entry of entries) {
    expect(c.entryDetail(entry.id)).toMatchObject({ok:true, canRefund:entry.entryKind==="standard"});
  }
});
