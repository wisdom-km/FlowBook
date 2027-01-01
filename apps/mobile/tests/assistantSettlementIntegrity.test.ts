import { postingEvidence } from "../src/composition/assistantPostingEvidence";
import type { PersonalPostingProposal } from "@flowbook/core";
import { expect, it, vi } from "vitest";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv } from "./phase14ScanFixture";
import { readToolStream } from "../src/adapters/ai/assistantToolStream";

const endpoint = { model: "synthetic", baseUrl: "https://provider.invalid/v1", apiKey: "fixture-key" };
const logger = {info(){},warn(){},error(){}};
const context = {requestId:"isolated",text:"A1买菜实际扣了六十块，帮忙记账",accountReferences:["A1","A2"],
  creditReferences:["A1"],sentAt:"2026-12-26T02:00:00Z",timeZone:"Asia/Shanghai"};
const post = {action:"ledger.post",source:context.text,direction:"expense",directionSource:"买菜",
  amountSource:"六十块",description:"买菜",amountMinor:6000,currency:"CNY",accountRef:"A1",creditRef:"A1",
  commitment:"explicit",settlement:"occurred",scope:"single"};
function provider(fetchFn:()=>Promise<Response>,timeoutMs=1000){
  return createOpenAiGateway({chat:{...endpoint,assistantToolMode:"json"},vision:endpoint,logger,fetchFn,timeoutMs});
}
function wire(value:unknown) {
  return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(value)}}]});
}
it("accepts only an identical redundant expense credit identity bound to a current credit reference",async()=>{
  for(const [proposal,ctx,ok] of [
    [post,context,true],[post,{...context,creditReferences:[]},false],
    [{...post,creditRef:"A2"},context,false],[{...post,direction:"repayment"},context,false],
    [{...post,direction:"income"},context,false],[{...post,extra:"A1"},context,false],
  ] as const){
    const answer=await readToolStream(provider(async()=>wire(proposal)).proposeAssistantTool!({...ctx}));
    if(ok) expect(answer).toMatchObject({kind:"personal-posting",direction:"expense",accountRef:"A1"});
    else expect(answer).toBeNull();
  }
});
it.each([429,503])("classifies HTTP %d separately and sends exactly once",async status=>{
  let count=0;
  const gw=provider(async()=>{count++;return new Response(null,{status});});
  expect(await readToolStream(gw.proposeAssistantTool!(context))).toEqual({kind:"transport-failure",reason:status===429?"rate_limit":"transport"});
  expect(count).toBe(1);
});
it("enforces the deadline independently of a non-cooperative fetch and body reader",async()=>{
  const late=()=>new Promise<Response>(resolve=>setTimeout(()=>resolve(wire(post)),320));
  const gw=provider(late,30);
  const check=async(p:Promise<unknown>,expected:unknown)=>{
    const actual=await Promise.race([p,new Promise(resolve=>setTimeout(()=>resolve("stalled"),220))]);
    expect(actual).toEqual(expected);
  };
  await check(readToolStream(gw.proposeAssistantTool!(context)),{kind:"transport-failure",reason:"timeout"});
  const review=provider(async()=>({ok:true,json:late}) as unknown as Response);
  await check(review.verifyPersonalPosting!({requestId:"late",text:context.text,remainingMs:30}),null);
});
it("uses overlapping clock evidence once and refuses a truncated or contradictory clock",async()=>{
  const claim="明天下午三点叫我看看音乐订阅到期没";
  const proposals=["三点","下午三点"];
  const {controller:c}=openEnv(provider(async()=>wire({action:"reminder.create",claim,source:"明天下午三点",
    title:"看看音乐订阅到期没",timeSource:proposals.shift(),commitment:"explicit"})));
  boot(c);
  await c.sendMessage(claim);
  expect(c.localReminders("2026-12")).toEqual([]);
  await c.sendMessage(claim);
  expect(c.localReminders("2026-12")).toMatchObject([{date:"2026-12-27",time:"15:00"}]);
});
it("previews a semantic date offset and checks the separate clock before saving once",async()=>{
  const claim="明儿早上九点叫我核一下会员续费";
  const {controller:c}=openEnv(provider(async()=>wire({action:"reminder.create",claim,source:"明儿",offsetDays:1,
     timeSource:"早上九点",title:"核一下会员续费",commitment:"explicit"})));
  boot(c);
  const result=await c.sendMessage(claim);
  expect(c.localReminders("2026-12")).toEqual([]);
  expect(result).toMatchObject({cards:[{simulation:"pending",toolResult:expect.stringContaining("2026-12-27 09:00")}]});
  if(!("cards" in result))throw Error("missing card");
  const id=result.cards[0]!.id;
  await c.resolveAssistantReminder(id,"confirm");
  await c.resolveAssistantReminder(id,"confirm");
  expect(c.localReminders("2026-12")).toMatchObject([{date:"2026-12-27",time:"09:00"}]);
  expect(c.searchLedger("", "all")).toEqual({ok:true,days:[]});
});

it("keeps reference digits separate from an immediately adjacent Chinese amount",()=>{
  const source="从A1还了A2二十块，帮忙记下来";
  const proposal:PersonalPostingProposal={kind:"personal-posting",direction:"repayment",directionSource:"还了",
    amountSource:"二十块",amountMinor:2000,source,currency:"CNY",accountRef:"A1",creditRef:"A2",description:"还了",
    commitment:"explicit",settlement:"occurred",scope:"single"};
  expect(postingEvidence(proposal,source,context.sentAt).date).toBeTruthy();
  expect(postingEvidence({...proposal,amountMinor:2200},source,context.sentAt).date).toBeUndefined();
});
it.each([
  ["三十块钱","三十块钱",3000,true],
  ["三十块钱","三十块",3000,true],
  ["三十块钱","三十块人民币",3000,false],
  ["三十块五毛","三十块",3050,false],
  ["三十块五毛","三十块",3000,false],
  ["三十块五毛","三十块五毛",3000,false],
  ["三十块钱和十五元","三十块钱",3000,false],
] as const)("requires the quoted and whole amount to match %s / %s / %s", (value,amountSource,amountMinor,approved)=>{
  const source="A1给A2还了"+value+"，帮我记一下";
  const proposal:PersonalPostingProposal={kind:"personal-posting",direction:"repayment",directionSource:"还了",
    amountSource,amountMinor,source,currency:"CNY",accountRef:"A1",creditRef:"A2",description:"还了",
    commitment:"explicit",settlement:"occurred",scope:"single"};
  expect(Boolean(postingEvidence(proposal,source,context.sentAt).date)).toBe(approved);
});
it("a repayment needs both accounts but not a vendor-generated description",async()=>{
  const proposal={...post,source:"从A1扣了12元还A2，帮我记账",direction:"repayment",directionSource:"还",
    amountSource:"12元",amountMinor:1200,creditRef:"A2",description:undefined};
  const ctx={...context,text:proposal.source,creditReferences:["A2"]};
  for(const [value,accepted] of [[proposal,true],[{...proposal,creditRef:undefined},false],
    [{...proposal,accountRef:"A2"},false],[{...proposal,direction:"expense",creditRef:undefined},false]] as const){
    const actual=await readToolStream(provider(async()=>wire(value)).proposeAssistantTool!(ctx));
    if(accepted) expect(actual).toMatchObject({direction:"repayment",accountRef:"A1",creditRef:"A2"});
    else expect(actual).toBeNull();
  }
});
it.each([
 ["明天下午三点","明天","明天下午三点",undefined,true],
 ["明早九点","明早","明早九点",1,true],
 ["明晚七点","明晚","明晚七点",1,true],
 ["明晚七点","明晚","明晚七点",2,false],
 ["明天下午三点","明天","下午三点",2,false],
 ["明天三点或后天四点","明天","后天四点",undefined,false],
 ["明天下午三点或上午三点","明天下午三点","上午三点",undefined,false],
 ["明天早上九点","明天","早上九点",1,true],
 ["明儿十点","明儿","十点",1,"preview"],
 ["明儿十点","明儿","明儿十点",1,"preview"],
 ["明儿十点","明儿","十点",32,false],
 ["明儿或后天十点","明儿","十点",1,false],
] as const)("does not let model day interpretations override a literal date or conflicting clock %s",async(prefix,source,timeSource,offsetDays,expected)=>{
  const claim=prefix+"叫我看看会员续费";
  const {controller:c}=openEnv(provider(async()=>wire({action:"reminder.create",source,timeSource,claim,offsetDays,
    title:"看看会员续费",commitment:"explicit"})));
  boot(c);
  const r=await c.sendMessage(claim);
  expect(c.localReminders("2026-12")).toHaveLength(expected===true?1:0);
  if(expected==="preview")expect(r).toMatchObject({cards:[{simulation:"pending",toolResult:expect.stringContaining("2026-12-27 10:00")}]});
  if(!expected)expect(r).toMatchObject({cards:[]});
});

it("keeps both balances intact on a disconnected or malformed review, then replays a manual resend once",async()=>{
  const queue:Array<() => Response>=[];
  const {controller:c}=openEnv(provider(async()=>{
    if(!queue.length) throw Error("unexpected automatic request");
    return queue.shift()!();
  }));
  boot(c);
  const account=(name:string,presetCode:string|null)=>{
    const result=c.createAccountFromPicker({name,presetCode,openingBalanceText:presetCode?"0":"100",currency:"CNY",
      groupKind:presetCode?"liability":"liquid",last4:"",includeInNetWorth:true});
    if(!result.ok) throw Error("setup failed");
    return result.accountId;
  };
  const payer=account("储蓄户",null),target=account("抖音钱包（信用额度）","douyin-credit");
  const check=(bank:number,debt:number)=>{
    expect(c.accountDetail(payer)).toMatchObject({balanceMinor:bank});
    expect(c.accountDetail(target)).toMatchObject({balanceMinor:debt});
    expect(queue).toHaveLength(0);
  };
  const verdict={verdict:"allow",direction:"repayment",scope:"single",intent:"record",currency:"CNY",settlement:"occurred"};
  queue.push(()=>wire(post),()=>wire({...verdict,direction:"expense"}));
  await c.sendMessage(context.text.replace("A1","抖音月付"));
  check(10000,6000);
  const source="A1给A2还了三十块钱，帮我记一下";
  const proposal=()=>wire({...post,source,amountMinor:3000,amountSource:"三十块钱",directionSource:"还了",
    direction:"repayment",creditRef:"A2",description:undefined});
  const pay=()=>c.sendMessage("储蓄户给抖音钱包还了三十块钱，帮我记一下");
  for(const bad of [()=>{throw new TypeError("connection reset")},()=>wire({...verdict,amount:30}),
    ()=>wire({...verdict,direction:"expense"}),()=>new Response(null,{status:503})]){
    queue.push(proposal,bad);
    expect(await pay()).not.toHaveProperty("postingReceipt");
    check(10000,6000);
  }
  queue.push(proposal,()=>wire(verdict));
  const one=await pay();
  if(!("postingReceipt" in one) || !one.postingReceipt) throw Error("no receipt");
  check(7000,3000);
  queue.push(proposal,()=>wire(verdict));
  expect(await pay()).toMatchObject({postingReceipt:{entryId:one.postingReceipt.entryId,replayed:true}});
  check(7000,3000);
});

it("passes a one-turn day-list context without reminder names or the previous utterance",async()=>{
  const seen:Record<string,unknown>[]=[];
  const gateway=createOpenAiGateway({chat:{...endpoint,assistantToolMode:"json"},vision:endpoint,logger,
    fetchFn:async(_url,init)=>{
      const input=JSON.parse(JSON.parse(init.body).messages[1].content);
      seen.push(input);
      return wire(seen.length===1?{action:"reminder.list_day",source:"明天"}:{action:"none"});
    }});
  const {controller:c}=openEnv(gateway);
  boot(c);
  await c.sendMessage("提醒我明天9点核对特殊账目");
  await c.sendMessage("我明天有哪些事项");
  await c.sendMessage("后天呢");
  await c.sendMessage("谢谢");
  expect(seen.map(x=>x.previousReminderList)).toEqual([undefined,"day",undefined]);
  expect(JSON.stringify(seen[1])).not.toContain("特殊账目");
  expect(JSON.stringify(seen[1])).not.toContain("哪些事项");
});

it("does not discard a day part by hiding it in an interpreted date",async()=>{
  const claim="明儿下午三点叫我核实续费";
  const {controller:c}=openEnv(provider(async()=>wire({action:"reminder.create",claim,source:"明儿下午",offsetDays:1,
     timeSource:"三点",title:"核实续费",commitment:"explicit"})));
  boot(c);
  const result=await c.sendMessage(claim);
  expect(result).toMatchObject({cards:[]});
  expect(c.localReminders("2026-12")).toEqual([]);
});

it("traces a limited review by request id without retaining account data or key",async()=>{
  const info=vi.fn();
  const gw=createOpenAiGateway({chat:{...endpoint,assistantToolMode:"json"},vision:endpoint,
    logger:{...logger,info},fetchFn:async()=>new Response(null,{status:429}),timeoutMs:1000});
  const decision=await gw.verifyPersonalPosting!({requestId:"limit-qa",text:context.text,remainingMs:900});
  expect(decision).toBeNull();
  const record=info.mock.calls.find(([event])=>event==="assistant_posting_review");
  expect(record).toEqual(["assistant_posting_review","limit-qa","mobile.assistant",
    {reason_code:"rate_limit",duration_ms:expect.any(Number)}]);
  expect(JSON.stringify(info.mock.calls)).not.toContain(context.text);
  expect(JSON.stringify(info.mock.calls)).not.toContain(endpoint.apiKey);
  console.info(JSON.stringify(record));
});

it("reconciles equivalent calendar days only with a fully verifiable original clock",async()=>{
  const claim="明早九点喊我检查会员的自动续费";
  const proposals=[["后天","明早九点"],["明天","明早八点"],["明天","明早九点"]];
  const {controller:c}=openEnv(provider(async()=>{
    const [source,timeSource]=proposals.shift()!;
    return wire({action:"reminder.create",claim,source,timeSource,offsetDays:1,
      title:"检查会员的自动续费",commitment:"explicit"});
  }));
  boot(c);
  await c.sendMessage(claim);
  await c.sendMessage(claim);
  expect(c.localReminders("2026-12")).toEqual([]);
  await c.sendMessage(claim);
  expect(c.localReminders("2026-12")).toMatchObject([{date:"2026-12-27",time:"09:00"}]);
});

it("uses constrained JSON only for the tested Ark low-thinking stream and independent review",async()=>{
  for (const official of [true,false]) {
    const sent: {response_format?: unknown; reasoning_effort?: string; messages:{content:string}[]}[]=[];
    const api=createOpenAiGateway({logger,vision:endpoint,chat:{...endpoint,model:"kimi-k3.2-flash",
      baseUrl:official?"https://ark.cn-beijing.volces.com/api/plan/v3":endpoint.baseUrl,
      assistantToolReasoning:"low",assistantToolMode:"json-stream"},fetchFn:async (_url,init)=>{
        sent.push(JSON.parse(init.body));
        return sent.length===1?new Response(null,{status:503}):wire({verdict:"allow"});
      }});
    await readToolStream(api.proposeAssistantTool!(context));
    expect(await api.verifyPersonalPosting!({text:context.text,requestId:"review",remainingMs:1000})).toBeNull();
    expect(sent).toHaveLength(2);
    for(const body of sent) {
      expect(body.response_format).toEqual(official?{type:"json_object"}:undefined);
      expect(body.reasoning_effort).toEqual(official?"low":undefined);
    }
    if(official) {
      expect(sent[0]?.messages[0]?.content).not.toContain("repayment.edit");
      expect(sent[0]?.messages[0]?.content).toContain("ledger.post");
    }
  }
});

it("refuses a late success even if a suspended event loop has not run its abort timer",async()=>{
  let elapsed=1;
  const clock=vi.spyOn(performance,"now").mockImplementation(()=>elapsed);
  try {
    const api=provider(async()=>{
      elapsed+=11000;
      return wire({verdict:"allow",direction:"expense",scope:"single",settlement:"occurred",intent:"record",currency:"CNY"});
    });
    expect(await api.verifyPersonalPosting!({text:context.text,requestId:"paused",remainingMs:2000})).toBeNull();
  } finally { clock.mockRestore(); }
});
