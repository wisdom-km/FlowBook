import { changeAssistantRepayment, type Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import type { ScopedSimulation } from "./assistantPilotCards";
import type { AssistantTurnReply } from "./chatThread";
import { readMoneyMentions } from "./assistantMoneyEvidence";
import { commandOf } from "./controllerSupport";

export function repaymentChanges(deps:AppControllerDeps,cards:Map<string,ScopedSimulation>,after:(scope:string,ids:string[])=>void) {
  let last: {scope:string; id:string}|undefined;
  const remember=(scope:string,result:AssistantTurnReply)=>{
    const r=result.postingReceipt;
    last=r?.direction==="repayment" && r.status==="posted" && !r.replayed ? {scope,id:r.entryId}:undefined;
    return result;
  };
  function preview(frozen:typeof last,scope:string,workspace:Workspace,operation:"edit"|"void",source:string,
    utterance:string,refs:ReadonlyMap<string,string>,requestId:string,active:()=>boolean):AssistantTurnReply {
    const reject={text:"未能唯一核实最近一笔还款和金额，未改账。请查看流水详情。"};
    if(!frozen || frozen!==last || scope!==frozen.scope || source!==utterance || source.includes("【"))return reject;
    const lines=deps.store.listEntryLines(deps.actor,frozen.id);
    const entries=deps.store.listEntries(deps.actor,workspace.id);
    if(!lines.ok || !entries.ok || lines.value.length!==2)return reject;
    const original=entries.value.find(e=>e.id===frozen.id && e.approvalStatus==="posted");
    const payer=lines.value.find(l=>l.direction==="credit"), target=lines.value.find(l=>l.direction==="debit");
    if(!original || !payer || !target)return reject;
    for(const ref of utterance.match(/A[1-9]\d*/g)??[])if(![payer.accountId,target.accountId].includes(refs.get(ref)??""))return reject;
    const old=payer.amountMinor;
    const values=readMoneyMentions(utterance);
    const amount=operation==="edit"?values[0]?.minor:null;
    if(operation==="edit" ? values.length!==1 || !amount || amount===old : values.length>0)return reject;
    const title=amount?"确认修改还款":"确认撤销还款";
    const money=(n:number)=>(n/100).toFixed(2)+" 元";
    const id=deps.entryId();
    const state:ScopedSimulation["state"]={kind:"posting",status:"pending"};
    const replacementId=deps.entryId();
    cards.set(id,{scope,requestId,state,read:()=>{
      if(!active() || last!==frozen)return null;
      try {
        const result=changeAssistantRepayment(deps.store,commandOf(deps.actor,deps.logger,requestId,deps.now()),{
          workspaceId:workspace.id,entryId:frozen.id,payer:payer.accountId,target:target.accountId,old,
          date:original.txDate,description:original.description,amount:amount??null,voidId:deps.entryId(),replacementId});
        if(!result.ok)return null;
        last=amount?{scope,id:replacementId}:undefined;
        after(scope,[target.accountId]);
        state.postingEntryId=amount?replacementId:frozen.id;
        return amount?"已更正为 "+money(amount):"还款已冲销，原流水保留。";
      } catch {return null;}
    }});
    return {text:"请核对这笔还款，确认前不会改账。",financeRead:{title,source:original.txDate,
      facts:[original.description,"原金额 "+money(old),amount?"改为 "+money(amount):"将冲销此笔还款"],
      rows:[{id:frozen.id,label:"查看原流水",parts:[],detail:"entry"}],page:1,pageCount:1},
      card:{id,title,amountMinor:null,workspaceType:"personal",simulation:state}};
  }
  return {remember,freeze:()=>last,clear:()=>{last=undefined;},preview};
}
