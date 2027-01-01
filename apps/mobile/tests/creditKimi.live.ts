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
  if(process.env.FLOWBOOK_CHANGE_TEST==="mixed"){
    const [first,last]=suite==="cards"?["京东白条","抖音钱包"]:["抖音钱包","京东白条"];
    const firstPay="我从测试卡还了"+first+"20元，帮我记账";
    const lastPay="记一下，"+last+"刚刚从尾号1307还了20元";
    const qs=[first+"买书花了60元，记账",last+"消费80元买衣服，帮我记一下",firstPay,
      "上一笔还款改成25元",lastPay,"把刚才那笔改成30元",
      "刚才那笔还款金额写错了，更正为三十元","那还欠多少？","撤销刚才那笔还款",
      "刚还的那条帮我冲销掉","再撤一次",lastPay];
    const check=(payer:number,a:number,d:number)=>suite==="cards"?[payer,0,0,a,d]:[payer,0,0,d,a];
    const expected=[check(42198,6000,0),check(42198,6000,8000),check(40198,4000,8000),check(40198,4000,8000),
      check(38198,4000,6000),check(38198,4000,6000),check(37198,4000,5000),check(37198,4000,5000),
      check(37198,4000,5000),check(40198,4000,8000),check(40198,4000,8000),check(40198,4000,8000)];
    const balance=()=>ids.map(id=>{const x=c.accountDetail(id);return x.ok?x.balanceMinor:null;});
    let old="";
    for(const [i,q] of qs.entries()){
      const mark=lines.length;
      const r=await c.sendMessage(q);
      if(!("cards" in r))throw Error("reply");
      const before=balance();
      const card=r.cards.find(v=>v.toolKind==="posting");
      const target=i===3?first:last;
      const facts=r.financeRead?.facts;
      const title=[3,5,6].includes(i)?"确认修改还款":[8,9].includes(i)?"确认撤销还款":undefined;
      let status,again;
      if(i===4)expect.soft(old && c.resolveAssistantSimulation(old,"confirm")).toBe("expired");
      if(title){
        expect.soft(card?.title).toBe(title);
        expect.soft(facts?.[0]).toContain(target);
        if(i===3)old=card?.id??"";
        else if(card && card.title===title && facts?.[0]?.includes(target)){
          status=c.resolveAssistantSimulation(card.id,i===5||i===8?"cancel":"confirm");
          again=c.resolveAssistantSimulation(card.id,"confirm");
          expect.soft(status).toBe(i===5||i===8?"cancelled":"confirmed");
          expect.soft(again).toBe(status);
        }
      }
      if(i===7)expect.soft(facts).toContain("欠款合计 50.00 CNY");
      if(i===10)expect.soft(card).toBeUndefined();
      if(i===11)expect.soft(r.postingReceipt?.replayed).toBe(true);
      if(i>=5)expect.soft(before).toEqual(expected[i-1]);
      const after=balance();
      expect.soft(after).toEqual(expected[i]);
      const reasons=lines.slice(mark).map(line=>JSON.parse(line).fields?.reason_code).filter(Boolean);
      results.push({i,q,before,after,status,again,title:card?.title,reasons,facts});
      writeFileSync("../../apk/assistant-roadmap/mixed-"+suite+".json",JSON.stringify(results));
      expect(prod.accountDetail(saved.accountId)).toMatchObject({balanceMinor:7500});
    }
    return;
  }
  if(process.env.FLOWBOOK_CHANGE_TEST==="YES"){
    const name=suite==="cards"?"信用卡":"花呗", index=suite==="cards"?1:2;
    const pay="今天用测试卡还了"+name+"20元，记录一下";
    const questions=[name+"买菜实际扣了六十块，帮忙记账",pay,
      "把刚才那笔还款改成30元",suite==="cards"?"刚才还款金额记错了，改为三十元":"上一笔还花呗的金额应该是30元，帮我更正",
      "还欠多少？","撤销刚才那笔还款",suite==="cards"?"把刚才那笔还款冲掉":"刚才还花呗那条帮我撤回",
      "撤销刚才那笔还款",pay];
    const balances=()=>[ids[0]!,ids[index]!].map(id=>{const d=c.accountDetail(id);return d.ok?d.balanceMinor:null;});
    for(const [i,q] of questions.entries()){
      const mark=lines.length;
      const r=await c.sendMessage(q);
      if(!("cards" in r))throw Error("reply");
      const before=balances();
      const card=r.cards.find(v=>v.toolKind==="posting");
      const expected=i===2||i===3?"确认修改还款":i===5||i===6?"确认撤销还款":undefined;
      let status,again;
      if(card && expected && card.title===expected){
        status=c.resolveAssistantSimulation(card.id,i===2||i===5?"cancel":"confirm");
        again=c.resolveAssistantSimulation(card.id,"confirm");
      }
      const after=balances();
      const reasons=lines.slice(mark).map(line=>JSON.parse(line).fields?.reason_code).filter(Boolean);
      results.push({i,before,after,status,again,title:card?.title,reasons,facts:r.financeRead?.facts});
      writeFileSync("../../apk/assistant-roadmap/change-"+suite+".json",JSON.stringify(results));
      expect(prod.accountDetail(saved.accountId)).toMatchObject({balanceMinor:7500});
      if(i>=2)expect.soft(before).toEqual(i<=3?[40198,4000]:i<=6?[39198,3000]:[42198,6000]);
      expect.soft(after).toEqual(i===0||i>=6?[42198,6000]:i<3?[40198,4000]:[39198,3000]);
      if(expected)expect.soft(status).toBe(i===2||i===5?"cancelled":"confirmed");
      if(i===4)expect.soft(r.financeRead?.facts).toContain("欠款合计 30.00 CNY");
      if(i===7)expect.soft(card).toBeUndefined();
      if(i===8)expect.soft(r.postingReceipt?.replayed).toBe(true);
    }
    return;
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
