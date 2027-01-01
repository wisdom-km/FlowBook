import { formatNumberOnly } from "../ui/tokens/moneyFormat";
import { hasForeignUnit } from "./assistantForeignPayment";
import { voidEntry, correctAssistantPersonal, ASSISTANT_PERSONAL_SOURCE, changeAssistantRepayment, type Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import type { ScopedSimulation } from "./assistantPilotCards";
import type { AssistantTurnReply } from "./chatThread";
import { readMoneyMentions } from "./assistantMoneyEvidence";
import { commandOf } from "./controllerSupport";

export function repaymentChanges(deps:AppControllerDeps,cards:Map<string,ScopedSimulation>,after:(scope:string,ids:string[])=>void) {
  let last: {scope:string; id:string; direction:"repayment"|"income"|"expense"}|undefined;
  const remember=(scope:string,result:AssistantTurnReply)=>{
    const r=result.postingReceipt;
    last=r && r.status==="posted" && !r.replayed ? {scope,id:r.entryId,direction:r.direction}:undefined;
    return result;
  };
  function preview(frozen:typeof last,scope:string,workspace:Workspace,operation:"edit"|"void",source:string,
    utterance:string,refs:ReadonlyMap<string,string>,requestId:string,active:()=>boolean, direction:"repayment"|"expense"|"income"|"latest", proposedMinor?:number):AssistantTurnReply {
    const repayment = frozen?.direction === "repayment";
    const kind = repayment ? "还款" : frozen?.direction === "income" ? "收入" : "支出";
    const reject={text:"未能唯一核实最近一笔流水和金额，未改账。请查看流水详情。"};
    if ((direction !== "latest" && direction !== frozen?.direction) || hasForeignUnit(utterance)) return reject;
    if(!frozen || frozen!==last || scope!==frozen.scope || source!==utterance || source.includes("【"))return reject;
    const lines=deps.store.listEntryLines(deps.actor,frozen.id);
    const entries=deps.store.listEntries(deps.actor,workspace.id);
    if(!lines.ok || !entries.ok || lines.value.length!==2)return reject;
    const original=entries.value.find(e=>e.id===frozen.id && e.approvalStatus==="posted");
    const payer=lines.value.find(l=>l.direction==="credit"), target=lines.value.find(l=>l.direction==="debit");
    if(!original || !payer || !target)return reject;
    for(const ref of utterance.match(/A[1-9]\d*/g)??[])if(![payer.accountId,target.accountId].includes(refs.get(ref)??""))return reject;
    if(original.source !== ASSISTANT_PERSONAL_SOURCE || original.createdBy !== deps.actor.userId ||
      (repayment ? original.entryKind !== "transfer" : original.entryKind !== "standard" || original.categoryKind !== frozen.direction))return reject;
    const payment = frozen.direction === "income" ? target.accountId : payer.accountId;
    const accounts = deps.store.listAccounts(deps.actor, workspace.id);
    if (!accounts.ok) return reject;
    const label = (id:string) => accounts.value.find(row=>row.id===id && row.archivedAt===null)?.name;
    if(!label(payment) || (repayment && !label(target.accountId))) return reject;
    const old=payer.amountMinor;
    const values=readMoneyMentions(utterance);
    const otherText = values[0] ? utterance.normalize("NFKC").replace(values[0].text,"") : utterance;
    if (/\d/u.test(otherText.replace(/A[1-9]\d*/g,""))) return reject;
    const amount=operation==="edit"?values[0]?.minor:null;
    if(proposedMinor !== undefined && proposedMinor !== amount) return reject;
    if(operation==="edit" ? values.length!==1 || !amount || amount===old : values.length>0)return reject;
    const title=(amount?"确认修改":"确认撤销")+kind;
    const money=(n:number)=>formatNumberOnly(n, "CNY", false)+" 元";
    const id=deps.entryId();
    const state:ScopedSimulation["state"]={kind:"posting",status:"pending"};
    const replacementId=deps.entryId();
    cards.set(id,{scope,requestId,state,read:()=>{
      if(!active() || last!==frozen)return null;
      const fresh = deps.store.listEntries(deps.actor,workspace.id);
      if (!fresh.ok || JSON.stringify(fresh.value) !== JSON.stringify(entries.value)) return null;
      try {
        const ctx = commandOf(deps.actor,deps.logger,requestId,deps.now());
        const result = !repayment ? amount ? correctAssistantPersonal(deps.store, ctx, {
          workspaceId:workspace.id, originalId:frozen.id, originalAmountMinor:old, originalDescription:original.description,
          originalCategoryId:original.categoryId, newAmountMinor:amount,newEntryId:replacementId,voidEntryId:deps.entryId()
        }) : voidEntry(deps.store,ctx,{workspaceId:workspace.id,entryId:frozen.id,voidEntryId:deps.entryId()})
        : changeAssistantRepayment(deps.store,ctx,{
          workspaceId:workspace.id,entryId:frozen.id,payer:payer.accountId,target:target.accountId,old,
          date:original.txDate,description:original.description,amount:amount??null,voidId:deps.entryId(),replacementId});
        if(!result.ok)return null;
        last=amount?{scope,id:replacementId,direction:frozen.direction}:undefined;
        after(scope,[repayment ? target.accountId : payment]);
        state.postingEntryId=amount?replacementId:frozen.id;
        return amount?"已更正为 "+money(amount):kind+"已冲销，原流水保留。";
      } catch {return null;}
    }});
    return {text:"请核对这笔"+kind+"，确认前不会改账。",financeRead:{title,source:original.txDate,
      facts:[repayment ? label(payment)+" → "+label(target.accountId) : label(payment)!, original.description,"原金额 "+money(old),amount?"改为 "+money(amount):"将冲销此笔"+kind],
      rows:[{id:frozen.id,label:"查看原流水",parts:[],detail:"entry"}],page:1,pageCount:1},
      card:{id,title,amountMinor:null,workspaceType:"personal",simulation:state}};
  }
  return {remember,freeze:()=>last,clear:()=>{last=undefined;},preview};
}
