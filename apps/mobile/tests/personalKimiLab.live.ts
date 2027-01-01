import { it, expect } from "vitest";
import { writeFileSync } from "node:fs";
import { testKimi } from "../src/composition/testKimi";
import { openEnv, boot } from "./phase14ScanFixture";
import { testGateway } from "../src/composition/testSpacePorts";
it("calls live Kimi only for isolated synthetic messages", async () => {
  const key = process.env.FLOWBOOK_LAB_TEST;
  if(!key) throw Error("configuration missing");
  let active = true;
  let calls = 0;
  const model = "kimi-k3.2-flash";
  const results: unknown[]=[];
  const gateway=testKimi({baseUrl:"https://ark.cn-beijing.volces.com/api/plan/v3",model,assistantToolMode:"json-stream",assistantToolReasoning:"low",apiKey:key},()=>active,async(url,init)=>{
    if(++calls>10 || url!=="https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions" || init.body.includes("正式隔离参照")) throw Error("boundary");
    const reply=await fetch(url,{...init,redirect:"error"});
    results.push({http:reply.status,stream:JSON.parse(init.body).stream});
    return reply;
  }, {logger:{info(){},error(){},warn(){}}});
  const prod=openEnv(testGateway).controller;
  boot(prod);
  const saved=prod.createAccountFromPicker({name:"正式隔离参照",last4:"",currency:"CNY",groupKind:"liquid",openingBalanceText:"75",includeInNetWorth:true,presetCode:null});
  if(!saved.ok) throw Error("seed");
  const c=openEnv(gateway).controller;
  boot(c);
  const card=c.createAccountFromPicker({name:"测试卡",last4:"1307",currency:"CNY",groupKind:"liquid",openingBalanceText:"421.98",includeInNetWorth:true,presetCode:null});
  if(!card.ok) throw Error("seed");
  const coffee="今天用测试卡实际付了20.99元买咖啡，帮我记账";
  for(const [i,text] of ["现在尾号1307还剩多少钱",coffee,coffee,"请帮我记一下，咖啡今天从测试卡付了20.99元","现在尾号1307还剩多少钱"].entries()){
    const r=await c.sendMessage(text);
    if (!("cards" in r)) throw Error("no response");
    const detail=c.accountDetail(card.accountId);
    results.push({i,receipt:r.postingReceipt?.status,pending:r.cards?.length,kind:r.financeRead?.title,balance:detail.ok?detail.balanceMinor:null,reference:prod.accountDetail(saved.accountId).ok});
    writeFileSync("../../apk/assistant-roadmap/live-lab2-proof.json",JSON.stringify(results));
    expect(prod.accountDetail(saved.accountId)).toMatchObject({balanceMinor:7500});
    expect(detail).toMatchObject({balanceMinor:i===0?42198:40099});
    if(i===3) expect(r.cards).toHaveLength(1);
    if(i===0||i===4) expect(JSON.stringify(r.financeRead)).toContain(i===0?"421.98":"400.99");
  }
  active=false;
  const before=calls;
  await c.sendMessage("查一下本月账单");
  expect(calls).toBe(before);
},100000);
