import { formatDisplayMoney } from "../ui/tokens/moneyFormat";
import { parseIsoDate, type AssistantDecision, type RecurringRule, type Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import type { ScopedSimulation } from "./assistantPilotCards";
import type { AssistantTurnReply } from "./chatThread";
import { readMoneyMentions } from "./assistantMoneyEvidence";
import { dateOf } from "./assistantPostingEvidence";
import { hasForeignUnit } from "./assistantForeignPayment";
import { financeDay } from "./controllerSupport";
import { reminderDateMentions } from "./reminderTimeEvidence";

type Change = Extract<AssistantDecision, {kind: "subscription-change"}>;

export function subscriptionPreview(deps: AppControllerDeps, cards: Map<string, ScopedSimulation>,
  workspace: Workspace, scope: string, requestId: string, text: string, proposal: Change,
  refs: ReadonlyMap<string,string>, sentAt: string, active: () => boolean): AssistantTurnReply {
  const reject = {text: "未更改订阅。新增请写明账户、名称、每月或每年、人民币金额和首次日期。取消请提供唯一的完整订阅名。"};
  if (proposal.source !== text || text.includes("【") || workspace.type !== "personal") return reject;
  const {actor,store} = deps;
  const adding = proposal.operation === "add";
  const load = () => {
    const rules = store.listRecurringRules(actor,workspace.id);
    const accounts = store.listAccounts(actor,workspace.id);
    if (!rules.ok || !accounts.ok) return null;
    return {rules: rules.value, accounts: accounts.value};
  };
  const before = load();
  if (!before) return reject;
  const matching = before.rules.filter(rule=>rule.status !== "cancelled" && rule.ruleKind === "subscription" &&
    rule.name.normalize("NFKC").trim().toLowerCase() === proposal.name.normalize("NFKC").trim().toLowerCase());
  const mentioned = [...text.matchAll(/A[1-9]\d*/g)].map(m=>refs.get(m[0]));
  const amounts = readMoneyMentions(text);
  let plan: RecurringRule;
  if (adding) {
    const accountId = refs.get(proposal.accountRef ?? "");
    const amountMinor = amounts[0]?.minor;
    const date = dateOf(proposal.dateSource ?? "",sentAt);
    if (matching.length || workspace.baseCurrency !== "CNY" || hasForeignUnit(text) ||
      !accountId || mentioned.length !== 1 || mentioned[0] !== accountId ||
      !date || !parseIsoDate(date).ok || date < financeDay(sentAt,"personal") || reminderDateMentions(text).length !== 1 ||
      amounts.length !== 1 || !amountMinor || !proposal.cycle || /A[1-9]\d*/.test(proposal.name)) return reject;
    plan = { id:deps.entryId(),workspaceId:workspace.id,name:proposal.name,accountId,amountMinor,currency:"CNY",
      ruleKind:"subscription",mode:"floating_draft",billingCycle:proposal.cycle,intervalDays:null,
      nextRunDate:date,autoRenew:true,trialEndDate:null,toCancel:false,remindDaysBefore:1,status:"active",lastActualAmountMinor:null };
  } else {
    const original = matching[0];
    if (matching.length !== 1 || original?.name !== proposal.name || original.status !== "active" ||
      amounts.length || mentioned.some(id=>id!==original.accountId)) return reject;
    plan = {...original,status:"cancelled",autoRenew:false,toCancel:false};
  }
  const account = before.accounts.find(row=>row.id===plan.accountId && !row.archivedAt);
  if (!account || (adding && (account.currency!=="CNY" || account.groupKind!=="liquid"))) return reject;
  const id=deps.entryId();
  const state: ScopedSimulation["state"]={kind:"posting",status:"pending"};
  const title=adding ? "确认新增订阅" : "确认停止本地订阅";
  cards.set(id,{scope,requestId,state,read:()=>{
    try {
      if(!active() || JSON.stringify(load())!==JSON.stringify(before) ||
          (adding && (before.rules.some(row=>row.id===plan.id) || plan.nextRunDate<financeDay(deps.now(),"personal")))) return null;
      const saved=store.saveRecurringRule(actor,plan);
      return !saved.ok ? null : adding ? "已添加到本机订阅，未记账。" : "已停止本机计划，服务商自动续费仍需自行取消。";
    } catch { return null; }
  }});
  const cycle = {monthly:"月",yearly:"年",weekly:"周",quarterly:"季",custom_days:String(plan.intervalDays)+"天"}[plan.billingCycle];
  return {text: "请核对本机计划。此操作不会扣款或变更服务商续费状态。",
    financeRead:{title,source:"当前个人账本",facts:[plan.name,account.name,"每"+cycle+" "+formatDisplayMoney(plan.amountMinor,plan.currency,false),
      (adding?"首次日期 ":"原定日期 ")+plan.nextRunDate],rows:[],page:1,pageCount:1},
    card:{id,title,amountMinor:null,workspaceType:"personal",simulation:state}};
}
