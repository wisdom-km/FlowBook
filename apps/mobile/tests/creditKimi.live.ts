import { it, expect } from "vitest";
import { writeFileSync } from "node:fs";
import { testKimi } from "../src/composition/testKimi";
import { openEnv, boot } from "./phase14ScanFixture";
import { testGateway } from "../src/composition/testSpacePorts";
it("calls live Kimi only for isolated synthetic messages", async () => {
  const key = process.env.FLOWBOOK_LAB_TEST;
  if(!key) throw Error("configuration missing");
  const suite = process.env.FLOWBOOK_CREDIT_SUITE;
  if(suite!=="cards" && suite!=="wallets") throw Error("choose one suite");
  const active = true;
  let calls = 0;
  const model = "kimi-k3.2-flash";
  const results: unknown[]=[];
  const gateway=testKimi({baseUrl:"https://ark.cn-beijing.volces.com/api/plan/v3",model,assistantToolMode:"json-stream",assistantToolReasoning:"low",apiKey:key},()=>active,async(url,init)=>{
    if(++calls>20 || url!=="https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions" || init.body.includes("正式隔离参照")) throw Error("boundary");
    const reply=await fetch(url,{...init,redirect:"error"});
    results.push({http:reply.status,stream:JSON.parse(init.body).stream});
    return reply;
  }, {logger:{info(){},error(){},warn(){}}});
  const prod=openEnv(testGateway).controller;
  boot(prod);
  const saved=prod.createAccountFromPicker({name:"正式隔离参照",last4:"",currency:"CNY",groupKind:"liquid",openingBalanceText:"75",includeInNetWorth:true,presetCode:null});
  if(!saved.ok) throw Error("seed");
  const {controller:c,lines}=openEnv(gateway);
  boot(c);
  const card=c.createAccountFromPicker({name:"测试卡",last4:"1307",currency:"CNY",groupKind:"liquid",openingBalanceText:"421.98",includeInNetWorth:true,presetCode:null});
  if(!card.ok) throw Error("seed");
  const ids=[card.accountId];
  for(const [name,presetCode,last4] of [["信用卡","credit-card","8612"],["花呗","huabei",""],
    ["京东白条","jd-credit",""],["抖音钱包（信用额度）","douyin-credit",""]] as const){
    const made=c.createAccountFromPicker({name,last4,currency:"CNY",groupKind:"liability",openingBalanceText:"0",includeInNetWorth:true,presetCode});
    if(!made.ok) throw Error("seed");
    ids.push(made.accountId);
  }
  const coffee="今天用尾号1307花了20.99元买咖啡，记一笔";
  const cases: [string,string,number[]][] = suite==="cards" ? [
    [coffee,"expense",[40099,0,0,0,0]],
    ["尾号8612信用卡刚刷了88.08元买日用品，帮我记账","expense",[40099,8808,0,0,0]],
    ["今天用尾号一三零七实际还了信用卡38.08元，帮我入账","repayment",[36291,5000,0,0,0]],
    ["那还欠多少？","欠款合计 50.00 CNY",[36291,5000,0,0,0]],
    ["花呗买菜实际扣了六十块，帮忙记账","expense",[36291,5000,6000,0,0]],
    ["今天用测试卡还了花呗20元，记录一下","repayment",[34291,5000,4000,0,0]],
    ["还欠多少？","欠款合计 40.00 CNY",[34291,5000,4000,0,0]],
    ["这个月净支出呢？","净支出 60.00 CNY",[34291,5000,4000,0,0]],
    ["那所有账户加起来本月净支出是多少？","净支出 169.07 CNY",[34291,5000,4000,0,0]],
    ["测试卡还剩多少","分币种合计 342.91 CNY",[34291,5000,4000,0,0]],
    [coffee,"replay",[34291,5000,4000,0,0]],
    ["从测试卡给花呗还了20元，记一下","duplicate",[34291,5000,4000,0,0]],
  ] : [
    ["京东白条刚刚买书花了45.80元，记到流水里","expense",[42198,0,0,4580,0]],
    ["白条的账我已经从尾号1307还了15.80元，记录一下","repayment",[40618,0,0,3000,0]],
    ["抖音钱包消费32元买饮料，帮我记一下","expense",[40618,0,0,3000,3200]],
    ["把我从测试卡还给抖音钱包的12元记到账上，已还","repayment",[39418,0,0,3000,2000]],
    ["还欠多少？","欠款合计 20.00 CNY",[39418,0,0,3000,2000]],
    ["测试卡现在还剩多少钱","分币种合计 394.18 CNY",[39418,0,0,3000,2000]],
    ["我这个月净支出多少？","净支出 77.80 CNY",[39418,0,0,3000,2000]],
    ...["明天想从测试卡还白条10元，先别记","帮我把花呗还了30元","记账，测试卡刚给白条还了500元","我没有用信用卡消费25元，别记"]
      .map(text=>[text,"hold",[39418,0,0,3000,2000]] as [string,string,number[]])
  ];
  for(const [i,[text,expected,balances]] of cases.entries()){
    const start=calls;
    const mark=lines.length;
    const r=await c.sendMessage(text);
    if(!("cards" in r)) throw Error("no reply");
    const actual=ids.map(id=>{const d=c.accountDetail(id);return d.ok?d.balanceMinor:null;});
    const outcome=r.postingReceipt?.replayed ? "replay" : r.postingReceipt?.direction ??
      (r.cards.some(card=>card.toolKind==="posting")?"duplicate":r.financeRead?.facts.find(line=>line===expected) ??
      (!r.cards.length && !r.financeRead && !r.financialReminder ? "hold":"unknown"));
    const reasons=lines.slice(mark).map(line=>JSON.parse(line).fields?.reason_code)
      .filter((code:unknown)=>typeof code==="string" && code.length<60);
    const scope = r.financeRead?.source.split(" · ").at(-1);
    results.push({turn:i+1,outcome,actual,requests:calls-start,reasons});
    if (suite==="cards" && i===7) expect.soft(scope).toBe("花呗");
    if (suite==="cards" && i===8) expect.soft(scope).toBe("全部账户");
    writeFileSync(`../../apk/assistant-roadmap/credit-${suite}.json`,JSON.stringify(results));
    expect(prod.accountDetail(saved.accountId)).toMatchObject({balanceMinor:7500});
    expect.soft(calls).toBeGreaterThan(start);
    expect.soft(actual).toEqual(balances);
    expect.soft(outcome).toBe(expected);
  }
},220000);
