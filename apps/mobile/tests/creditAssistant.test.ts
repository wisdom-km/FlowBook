import { it, expect } from "vitest";
import { type AiGatewayPort, CREDIT_PRESETS } from "@flowbook/core";
import { prepareAssistantUtterance } from "../src/composition/assistantUtterance";
import { testGateway } from "../src/composition/testSpacePorts";
import { openEnv, boot } from "./phase14ScanFixture";

for (const preset of CREDIT_PRESETS) it("posts and repays once for "+preset.name, async () => {
  let repay = false;
  let review: "allow" | "deny" | "missing" = "allow";
  const gateway: AiGatewayPort = {
    ...testGateway,
    async *proposeAssistantTool({text}) {
      const args = { source:text, direction:repay?"repayment":"expense", accountRef: "A1",
        ...(repay ? {creditRef:"A2"} : {}), amountMinor:8808, amountSource:"88.08元",currency:"CNY",
        commitment:"explicit", settlement:"occurred",scope:"single", description:repay?"不可信的摘要":"超市",
        directionSource:repay?"还款":"消费" };
      yield {type:"start",transport:"json"};
      yield {type:"chunk",index:0,text:JSON.stringify({name:"ledger.post",arguments:args})};
      yield {type:"complete"};
    },
    async verifyPersonalPosting(){
      if (review === "missing") return null;
      if (review === "deny") return {verdict:"deny"};
      return {verdict:"allow",direction:repay?"repayment":"expense",
      scope:"single",currency:"CNY",intent:"record",settlement:"occurred"};}
  };
  const c=openEnv(gateway).controller;
  boot(c);
  function make(name:string,last4:string,credit:boolean){
    const result=c.createAccountFromPicker({name,last4,currency:"CNY",groupKind:credit?"liability":"liquid",
      openingBalanceText:credit?"0":"200",includeInNetWorth:true,presetCode:credit?preset.code:null});
    if(!result.ok)throw Error(result.message);
    return result.accountId;
  }
  const cash=make("备用卡","1307",false), debt=make(preset.name,"8612",true);
  const spend="记一下，尾号8612超市消费88.08元";
  const pay="记账，从尾号一三零七给尾号8612实际还款88.08元";
  expect(await c.sendMessage(spend)).toHaveProperty("postingReceipt");
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:8808});
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:20000});
  repay=true;
  const [one,two]=await Promise.all([c.sendMessage(pay),c.sendMessage(pay)]);
  if (!("postingReceipt" in one) || !one.postingReceipt) throw Error("missing receipt");
  const id=one.postingReceipt.entryId;
  expect(two).toMatchObject({postingReceipt:{entryId:id,direction:"repayment"}});
  expect(c.entryDetail(id)).not.toHaveProperty("canCorrectAssistantAmount");
  expect(c.entryDetail(id)).toMatchObject({description:"备用卡 → "+preset.name+" 还款"});
  expect(c.entryDetail(id)).toMatchObject({lines:expect.arrayContaining([
    expect.objectContaining({accountName:"备用卡",direction:"credit",amountMinor:8808}),
    expect.objectContaining({accountName:preset.name,direction:"debit",amountMinor:8808}),
  ])});
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:0});
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:11192});
  review = "missing";
  const warned = await c.sendMessage("记账，备用卡已经还款88.08元到"+preset.name);
  expect(warned).toMatchObject({text: expect.stringContaining("可能重复"), cards: []});
  expect(warned).not.toHaveProperty("postingReceipt");
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:11192});
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:0});
  make("另一张卡","9922",false);
  expect(await c.sendMessage("另一张卡给尾号8612还款88.08元，记账")).toMatchObject({text:expect.not.stringContaining("可能重复")});
  review = "deny";
  expect(await c.sendMessage(pay+"。")).toMatchObject({text:expect.not.stringContaining("可能重复")});
  review = "allow";
  const changed=await c.sendMessage(pay+"。");
  expect(changed).toMatchObject({cards:[{toolKind:"posting"}]});
  if(!("cards" in changed)) throw Error("missing duplicate check");
  expect(c.resolveAssistantSimulation(changed.cards[0]!.id,"confirm")).toBe("expired");
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:0});
  expect(c.voidEntry(id).posted).toBe(true);
  expect(c.voidEntry(id).posted).toBe(false);
  review = "missing";
  expect(await c.sendMessage(pay+"。")).toMatchObject({text:expect.not.stringContaining("可能重复")});
  review = "allow";
  expect(await c.sendMessage(pay)).toMatchObject({postingReceipt:{entryId:id,status:"voided"}});
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:8808});
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:20000});
  for(const invalid of ["从尾号8612给尾号1307还款88.08元","尾号8612还款88.08元","从尾号1307给尾号9999还款88.08元"])
    expect(await c.sendMessage(invalid)).not.toHaveProperty("postingReceipt");
  make("同尾号","1307",false);
  expect(await c.sendMessage(pay)).not.toHaveProperty("postingReceipt");
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:20000});
});

it("separates the masked account and the next price and never exposes the card tail",()=>{
  const cards=[{id:"cash",name:"备用卡"},{id:"credit",name:"信用卡"}];
  const prepare=(text:string)=>prepareAssistantUtterance(text,cards,undefined,id=>id==="cash"?"1307":"8612");
  expect(prepare("从尾号一三零七还信用卡38.08元")?.utterance).toBe("从A1还A2 38.08元");
  expect(prepare("信用卡８８元")?.utterance).toBe("A1 ８８元");
  expect(prepare("尾号1307花了20.99元")?.utterance).toBe("A1花了20.99元");
});

for (const [preset,interrupt] of CREDIT_PRESETS.flatMap(item=>[false,true].map(interrupted=>[item,interrupted] as const))) it((interrupt?"rejects stale transfer after invalid response for ":"changes a verified transfer once for ")+preset.name, async () => {
  let repay = false; let change="";
  const gateway: AiGatewayPort = {
    ...testGateway,
    async *proposeAssistantTool({text}) {
      if(change==="invalid"){
        yield {type:"start",transport:"json"};
        yield {type:"chunk",index:0,text:"{}"};
        yield {type:"complete"};
        return;
      }
      if(change){
        yield {type:"start",transport:"json"};
        yield {type:"chunk",index:0,text:JSON.stringify({name:"ledger.change",arguments:{operation:change,target:"latest",source:text,...(text==="更正为30元"?{amountMinor:3000}:text==="请改30元"?{amountMinor:3100}:{})}})};
        yield {type:"complete"};
        return;
      }
      const args = { source:text, direction:repay?"repayment":"expense", accountRef: "A1",
        ...(repay ? {creditRef:"A2"} : {}), amountMinor:8808, amountSource:"88.08元",currency:"CNY",
        commitment:"explicit", settlement:"occurred",scope:"single", description:repay?"不可信的摘要":"超市",
        directionSource:repay?"还款":"消费" };
      yield {type:"start",transport:"json"};
      yield {type:"chunk",index:0,text:JSON.stringify({name:"ledger.post",arguments:args})};
      yield {type:"complete"};
    },
    async verifyPersonalPosting(){return {verdict:"allow",direction:repay?"repayment":"expense",
      scope:"single",currency:"CNY",intent:"record",settlement:"occurred"};}
  };
  const c=openEnv(gateway).controller;
  boot(c);
  function make(name:string,last4:string,credit:boolean){
    const result=c.createAccountFromPicker({name,last4,currency:"CNY",groupKind:credit?"liability":"liquid",
      openingBalanceText:credit?"0":"200",includeInNetWorth:true,presetCode:credit?preset.code:null});
    if(!result.ok)throw Error(result.message);
    return result.accountId;
  }
  const cash=make("备用卡","1307",false), debt=make(preset.name,"8612",true);
  const spend="记一下，尾号8612超市消费88.08元";
  const pay="记账，从尾号一三零七给尾号8612实际还款88.08元";
  expect(await c.sendMessage(spend)).toHaveProperty("postingReceipt");
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:8808});
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:20000});
  repay=true;
  expect(await c.sendMessage(pay)).toHaveProperty("postingReceipt");
  change="edit";
  async function card(text:string){
    const r=await c.sendMessage(text);
    if(!("cards" in r) || !r.cards[0])throw Error("no preview");
    return r.cards[0].id;
  }
  if(interrupt){
    const stale=await card("更正为30元");
    change="invalid";
    await c.sendMessage("刚用备用卡给抖音钱包还了20元");
    change="edit";
    const next=await c.sendMessage("把刚才那笔改成30元");
    expect("cards" in next && next.cards.length).toBe(0);
    change="void";
    const revoke=await c.sendMessage("撤销刚才那笔还款");
    expect("cards" in revoke && revoke.cards.length).toBe(0);
    expect(c.resolveAssistantSimulation(stale,"confirm")).toBe("expired");
    expect(c.accountDetail(cash)).toMatchObject({balanceMinor:11192});
    return;
  }
  expect(await c.sendMessage("请改30元")).toMatchObject({cards:[]});
  const first=await card("更正为30元");
  const other=await card("改为40元");
  expect(c.resolveAssistantSimulation(first,"confirm")).toBe("confirmed");
  expect(c.resolveAssistantSimulation(first,"confirm")).toBe("confirmed");
  expect(c.resolveAssistantSimulation(other,"confirm")).toBe("expired");
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:17000});
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:5808});
  change="void";
  expect(c.resolveAssistantSimulation(await card("撤销上一笔"),"cancel")).toBe("cancelled");
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:17000});
  expect(c.resolveAssistantSimulation(await card("撤回还款"),"confirm")).toBe("confirmed");
  expect(c.accountDetail(cash)).toMatchObject({balanceMinor:20000});
  expect(c.accountDetail(debt)).toMatchObject({balanceMinor:8808});
  expect(c.archivePersonalAccount(debt)).toBeTruthy();
  const spare=make("备用信用","9911",true);
  expect(c.archivePersonalAccount(spare)).toBe("");
  expect(c.accountDetail(spare).ok).toBe(false);
  const assets=await c.assets();
  if(!assets.ok)throw Error("assets unavailable");
  const ids=assets.groups.flatMap(group=>group.accounts.map(account=>account.id));
  expect(ids).toContain(debt);
  expect(ids).not.toContain(spare);
});
