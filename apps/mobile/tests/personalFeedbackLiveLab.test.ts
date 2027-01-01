import { expect, it } from "vitest";
import { testGateway } from "../src/composition/testSpacePorts";
import { testKimi } from "../src/composition/testKimi";
import { openBooks, mustPost } from "./dailyBooksFixture";
import { openEnv, boot, switchTo } from "./phase14ScanFixture";
import { acknowledgeLocal, firstDueReminder, saveLocalReminder } from "../src/adapters/sqlite/localReminders";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

it("limits Kimi to the approved session and endpoint", async () => {
  const endpoint = { baseUrl:"https://ark.cn-beijing.volces.com/api/plan/v3", model:"kimi-k3.2-flash", assistantToolMode:"json-stream" as const, apiKey:"fixture" };
  const options = { logger: { info(){}, warn(){}, error(){} } };
  let active = true;
  let calls = 0;
  const send = async () => { calls++; throw new Error("offline"); };
  expect(() => testKimi({...endpoint,baseUrl:"https://invalid.example"},()=>true,send,options)).toThrow();
  expect(() => testKimi(null,()=>true,send,options)).toThrow();
  const gateway = testKimi(endpoint,()=>active,send,options);
  expect(gateway.extractVision).toBe(testGateway.extractVision);
  const {controller}=openEnv(gateway);
  boot(controller);
  await controller.sendMessage("本月花了多少");
  expect(calls).toBe(1);
  active=false;
  await controller.sendMessage("现在还有多少钱");
  expect(calls).toBe(1);
});

it("acknowledges only due, current and matching revisions without removing history", () => {
  const {controller,dir}=openEnv(testGateway);
  const {personalId,companyId}=boot(controller);
  const db=openNodeSqlExecutor(dir+"/ledger.db");
  try {
    const now=Date.parse("2026-12-26T08:00:00Z");
    saveLocalReminder(db,personalId,"r1",{title:"测试续费",date:"2026-12-26",time:"09:00"},now,undefined);
    const row=controller.dueReminder()!;
    expect(row.id).toBe("r1");
    expect(acknowledgeLocal(db,row,now-1)).toBe(false);
    expect(acknowledgeLocal(db,{...row,revision:2},now)).toBe(false);
    switchTo(controller,companyId);
    expect(controller.dueReminder()).toBeNull();
    switchTo(controller,personalId);
    expect(acknowledgeLocal(db,row,now)).toBe(true);
    expect(acknowledgeLocal(db,row,now)).toBe(false);
    expect(firstDueReminder(db,personalId,now)).toBeNull();
    expect(controller.localReminders("2026-12")[0]?.state).toBe("dismissed");
  } finally {db.closeSync();}
});

it("keeps credit spending and repayment separate from the credit limit", () => {
  const {controller:c}=openBooks();
  for(const name of ["信用卡","花呗","京东白条","抖音钱包"]) expect(c.searchBanks(name,"all")[0]?.groupKind).toBe("liability");
  const draft={name:"测试信用卡",last4:"8123",currency:"CNY" as const,groupKind:"liability" as const,openingBalanceText:"0",includeInNetWorth:true,presetCode:"credit-card",billingDayText:"5",dueDayText:"23",creditLimitText:"5000"};
  expect(c.createAccountFromPicker({...draft,dueDayText:"32"}).ok).toBe(false);
  const made=c.createAccountFromPicker(draft);
  if(!made.ok) throw new Error(made.message);
  const id=made.accountId;
  expect(c.accountDetail(id)).toMatchObject({balanceMinor:0,credit:{limit:500000,billing:5,due:23}});
  const form={txDate:"2026-12-08",description:"购物",amountText:"88.08"};
  mustPost(c.postEntryForm({...form,kind:"expense",paymentAccountId:id,otherAccountId:"spend"}));
  expect(c.accountDetail(id)).toMatchObject({balanceMinor:8808});
  mustPost(c.postEntryForm({...form,description:"还款",kind:"transfer",paymentAccountId:"cash",otherAccountId:id}));
  expect(c.accountDetail(id)).toMatchObject({balanceMinor:0});
  expect(c.accountDetail("cash")).toMatchObject({balanceMinor:491192});
});

it("starts the calendar on the device day after year rollover and keeps manual navigation", () => {
  const {controller}=openEnv(testGateway,{now:()=>new Date(2027,0,1,0,5).toISOString()});
  boot(controller);
  expect(controller.calendar(true)).toMatchObject({year:2027,month:1,selectedDate:"2027-01-01"});
  controller.shiftMonth(-1);
  expect(controller.calendar(true)).toMatchObject({year:2026,month:12});
  controller.jumpToday();
  expect(controller.calendar(true)).toMatchObject({year:2027,month:1,selectedDate:"2027-01-01"});
});
