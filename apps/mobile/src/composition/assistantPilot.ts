import { previewRelativeDay } from "./reminderTimeEvidence";
import { repaymentChanges } from "./repaymentChange";
import { createAssistantToolExecution, type AssistantToolCall, type Workspace } from "@flowbook/core";
import { readToolStream } from "../adapters/ai/assistantToolStream";
import { executePersonalPosting, presentPersonalPosting } from "./assistantPostingTurn";
import { bindAssistantFinance } from "./assistantFinanceTurn";
import { subscriptionPreview } from "./subscriptionPreview";
import { bindReminderResolution, resolveAssistantCard, type ScopedSimulation } from "./assistantPilotCards";
import { isTransitionAccount } from "./manualEntryChoices";
import { prepareAccountContext } from "./assistantUtterance";
import { hasAssistantProposalEvidence } from "./assistantProposalEvidence";
import type { AppControllerDeps } from "./appControllerTypes";
import type { AssistantTurnDiagnostic, AssistantTurnReply, StoredCard } from "./chatThread";
import type { bindReminders } from "./reminders";
export function bindAssistantPilot(deps: AppControllerDeps, scope: () => string, hidden: () => boolean) {
  const finance = bindAssistantFinance(deps);
  const cards = new Map<string, ScopedSimulation>();
  const changes=repaymentChanges(deps,cards,finance.afterPosting);
  let recent: { readonly scope: string; readonly accountId: string } | undefined;
  let dayQueryScope: string | undefined;
  let clarifyCopy: ((title: string) => StoredCard | null) | undefined;
  async function handle(workspace: Workspace, text: string, sentAt: string, initialScope: string,
    reminder: Pick<ReturnType<typeof bindReminders>, "assistantList" | "makeFinancialDraft" | "freezeReference" | "targetMatches" | "prepareCreate" | "prepareReschedule" | "prepareCopy" | "prepareSnooze" | "cancellationTarget" | "cancelRecent" | "prepareUndo">,
    diagnostic?: AssistantTurnDiagnostic,
  ): Promise<AssistantTurnReply | null> {
    const previousReminderList = dayQueryScope === initialScope ? "day" : undefined;
    dayQueryScope = undefined;
    const pendingCopy = clarifyCopy;
    clarifyCopy = undefined;
    if (deps.assistantToolPilot === false || workspace.type !== "personal") return null;
    const simulation = /^模拟记账\s*([0-9]+)(?:\.([0-9]{1,2}))?\s*元$/.exec(text.normalize("NFKC").trim());
    const shortcut = /^查询账户\s+([^\r\n,，。;；！？!?]{1,80})$/.exec(text.trim())?.[1]?.trim();
    const gateway = deps.gateway;
    if (!simulation && !shortcut && !gateway?.proposeAssistantTool) return null;
    const requestId = diagnostic?.requestId ?? deps.requestId();
    const route = simulation || shortcut ? "local" : "semantic";
    const started = performance.now();
    function done(reason: string) {
      deps.logger.info("assistant_tool_pilot", requestId, "mobile.assistant", {
        route, reason_code: reason, duration_ms: Math.round(performance.now() - started),
      });
    }
    const active = () => scope() === initialScope && deps.actor.authorizedWorkspaceIds.includes(workspace.id);
    const manualReminder = (message: string) => ({ text: message,
      financialReminder: reminder.makeFinancialDraft(workspace, text, sentAt, () => active() && !hidden()) });
    if (!active()) { done("scope"); return { text: "账本或会话已切换，请重新发起操作。" }; }
    if (!simulation && hidden()) {
      done("hidden");
      return { text: "隐私模式已开启，请到账户页面查看。" };
    }
    const clarified = pendingCopy?.(text.trim());
    if (clarified) {
      done("reminder_proposal");
      return { text: "已核对原提醒。请确认复制。", card: clarified };
    }
    const list = () => {
      const result = deps.store.listAccounts(deps.actor, workspace.id);
      return result.ok ? result.value.filter(item => item.archivedAt === null && (item.includeInNetWorth || !isTransitionAccount(item.name))) : [];
    };
    const context = {
      workspaceId: workspace.id, sessionId: initialScope, revision: 0, personal: true, sentAt,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    let call: AssistantToolCall | null;
    let semantic = false;
    let references: ReadonlyMap<string, string> = new Map();
    if (simulation) {
      call = { name: "ledger.simulate", arguments: { amountMinor: Number(simulation[1] + (simulation[2] ?? "").padEnd(2, "0")) } };
    } else if (shortcut && list().some(item => item.name === shortcut)) {
      const matches = list().filter(item => item.name === shortcut);
      if (matches.length !== 1) return { text: "当前账本有多个同名账户，请在账户页面确认。" };
      references = new Map([["A1", matches[0]!.id]]);
      call = { name: "account.lookup", arguments: { reference: "A1" } };
    } else {
      if (!gateway?.proposeAssistantTool) return { text: "当前账本没有匹配账户，请核对名称。" };
      const previous = finance.recent(initialScope);
      const awaitingAccount = finance.awaitingAccount(initialScope);
      finance.clear();
      const { request, creditIds } = prepareAccountContext(deps, list(), text,
        recent?.scope === initialScope ? recent.accountId : undefined, previous?.recentAccounts);
      if (!request) {
        changes.clear(); done("privacy_review");
        return { text: "请移除敏感资料或改用本机账户页面，再试一次。" };
      }
      references = request.references;
      semantic = true;
      const frozen=changes.freeze();
      let decision;
      const frozenReminder = reminder.freezeReference(workspace, initialScope);
      try {
        decision = await readToolStream(gateway.proposeAssistantTool({
          requestId, text: request.utterance, accountReferences: [...references.keys()],
          creditReferences: [...references].filter(([,id]) => creditIds.has(id)).map(([ref]) => ref),
          recentAccountReference: request.recentAccountReference ?? (previous?.posted ? request.priorReferences[0] : undefined), sentAt, timeZone: context.timeZone,
          recentPostingDirection: frozen?.scope === initialScope ? frozen.direction : undefined,
          recentFinanceQuery: (previous && !previous.posted) || awaitingAccount ? {
            queryKind: previous?.query.kind ?? "balances", period: previous?.period, pendingAccount: awaitingAccount ? true : undefined,
            accountReferences: request.priorReferences,
          } : undefined,
          previousReminderList, recentReminderReference: frozenReminder.reference, recentReminderState: frozenReminder.state,
        }));
      } catch {
        decision = null;
      }
      diagnostic?.responseDone();
      if (!active() || hidden() || deps.gateway !== gateway) {
        done("scope");
        return { text: "当前状态已变化，请重新发起操作。" };
      }
      if(decision?.kind==="repayment-change" || decision?.kind==="entry-change"){
        done(decision.kind === "entry-change" ? "entry_preview" : "repayment_preview");
        return changes.preview(frozen,initialScope,workspace,decision.operation,decision.source,request.utterance,references,requestId,()=>active()&&!hidden()&&deps.gateway===gateway,
          decision.kind==="entry-change" ? decision.direction : "repayment",decision.amountMinor);
      }
      if (decision?.kind !== "finance-read") changes.clear();
      if (decision?.kind === "subscription-change") {
        done("subscription_preview");
        return subscriptionPreview(deps,cards,workspace,initialScope,requestId,request.utterance,decision,references,sentAt,
          () => active() && !hidden() && deps.gateway === gateway);
      }
      if (decision?.kind === "personal-posting") {
        try {
          return changes.remember(initialScope,await presentPersonalPosting(
            executePersonalPosting(deps, workspace, decision, request.utterance, references, sentAt, requestId,
              () => active() && !hidden() && deps.gateway === gateway, Math.floor(10_000 - (performance.now() - started))),
            cards, deps.entryId, initialScope, requestId, done,
            ids => finance.afterPosting(initialScope, ids),
          ));
        } catch {
          done("posting_storage"); return { text: "无法确认记账结果，请先查看本机流水。" };
        }
      }
      if (request.ambiguousAccount && (decision?.kind === "finance-read" || decision?.kind === "clarify" ||
          (decision?.kind === "tool" && decision.call.name === "account.lookup"))) {
        finance.accountClarification(initialScope);
        done("finance_clarify");
        return { text: "当前个人账本有多个同名账户，请补充卡片尾号。" };
      }
      if (decision?.kind === "finance-read") {
        const result = finance.read(decision, request.utterance, workspace, initialScope, references, list(), sentAt, previous);
        done(result.financeRead ? "finance_read" : "finance_clarify");
        return result;
      }
      if (decision?.kind === "transport-failure") {
        done(decision.reason);
        if (decision.reason === "rate_limit") return { text: "已达到模型调用频率或当日上限，本次未执行，请稍后再试。" };
        return decision.reason === "timeout" ? manualReminder("助手请求超时，这次没有执行操作。") :
          { text: "这次未能连接助手服务，没有执行操作。请检查连接后再试。" };
      }
      if (decision?.kind === "reminder-create") {
        if (decision.claim !== request.utterance || decision.commitment !== "explicit") {
          done("reminder_claim");
          return manualReminder("请明确是否要新增一条提醒。");
        }
        const tentative = decision.offsetDays !== undefined;
        const statement = decision.offsetDays === undefined ? text :
          previewRelativeDay(text, {...decision, offsetDays:decision.offsetDays}, sentAt);
        const prepared = statement && reminder.prepareCreate(workspace, initialScope, statement,
          tentative ? {...decision, source:decision.date} : decision, sentAt);
        if (!prepared) {
          done("reminder_evidence");
          return manualReminder("请核对提醒的日期、时间和事项，填写明确的未来时间。");
        }
        const { independentSource, title } = decision;
        const recentTitle = frozenReminder.title;
        const independentWords = independentSource?.replace(decision.source, "").replace(title, "").replace(/[\s\p{P}]/gu, "");
        const independent = independentSource && recentTitle && text.includes(independentSource) &&
          text.indexOf(independentSource) === text.lastIndexOf(independentSource) && independentWords &&
          !title.includes(recentTitle) && !recentTitle.includes(title);
        if (!tentative && (!frozenReminder.reference || independent) && decision.claim === text && !/[“”「」『』"？?]/u.test(text)) {
          done("reminder_create");
          return { text: (await prepared.apply()).text };
        }
        const id = deps.entryId();
        const state: ScopedSimulation["state"] = { kind: "reminder", status: "pending", reminderAction: "create", result: prepared.detail };
        cards.set(id, { scope: initialScope, requestId, state, applyReminder: async () => {
          return active() && !hidden() && deps.gateway === gateway ? prepared.apply()
            : { ok: false, text: "当前状态已变化，请重新发起操作。" };
        } });
        done("reminder_create");
        return { text: tentative ? "请确认日期和时间，我按你的说法推算了日期。" : "请核对要新增的提醒。", card: { id, title: "新增提醒", amountMinor: null,
          workspaceType: "personal", simulation: state } };
      }
      if (decision?.kind === "reminder-list") {
        if (decision.querySource !== request.utterance) {
          done("reminder_list_scope");
          return { text: "请明确是否要查看整天的提醒。你也可以在日历打开指定事项。" };
        }
        try {
          const result = reminder.assistantList(workspace, text, decision.date, decision.source, sentAt, decision.offsetDays, decision.targetTitle);
          if (result === null) {
            done("reminder_evidence");
            return { text: "请明确要查看提醒的日期。" };
          }
          if (!decision.targetTitle) dayQueryScope = initialScope;
          done("reminder_list");
          return { text: `按 ${decision.date} 查询了本机日历。`, card: { id: deps.entryId(), title: "本机提醒", amountMinor: null,
            workspaceType: "personal", simulation: { kind: "reminder", status: "confirmed", result } } };
        } catch {
          done("reminder_unavailable");
          return { text: "本机提醒暂不可用，请重试。" };
        }
      }
      if (decision?.kind === "reminder-copy-selection" || decision?.kind === "reminder-edit-selection") {
        const { source } = decision;
        const action = decision.kind === "reminder-copy-selection" ? "copy" : decision.action;
        const operation = { copy: "复制", cancel: "取消", reschedule: "改期" }[action];
        const prepare = () => {
          if (decision.kind === "reminder-copy-selection") return reminder.prepareCopy(workspace, initialScope, text, undefined, source, sentAt);
          if (decision.action === "reschedule") return reminder.prepareReschedule(workspace, initialScope, text, decision.time, source, sentAt);
          const original = reminder.cancellationTarget(workspace, initialScope, text, source, sentAt, "reference");
          return original ? { ok: true as const, detail: `${original.date} ${original.time} · ${original.title}`,
            apply: () => reminder.cancelRecent(initialScope, original) } : null;
        };
        const { targetDateSource, targetTimeSource } = decision;
        const targetSource = targetDateSource ?? targetTimeSource;
        const inScope = () => active() && !hidden() && deps.gateway === gateway && frozenReminder.valid() &&
          !frozenReminder.hasMultipleNamedTargets(text) && (!targetSource || reminder.targetMatches(workspace, initialScope, text,
            { targetKind: "reference", targetSource, targetDateSource, targetTimeSource }, sentAt, action, true));
        const candidate = frozenReminder.description;
        const prepared = inScope() && candidate ? prepare() : null;
        if (!candidate || !prepared?.ok) {
          done("reminder_target");
          return { text: "请明确一条原提醒及需要变更的日期和时间。" };
        }
        const id = deps.entryId();
        const state: ScopedSimulation["state"] = { kind: "reminder", status: "pending", reminderAction: action,
          reminderCandidate: candidate, result: prepared.detail };
        cards.set(id, { scope: initialScope, requestId, state,
          reminderSelectionValid: () => inScope() && prepare()?.ok === true,
          applyReminder: async () => {
            const current = inScope() ? prepare() : null;
            return current?.ok ? current.apply() : { ok: false, text: "提醒已变化，请重新发起操作。" };
          } });
        done("reminder_selection");
        return { text: `请先选择要${operation}的原提醒。选中后可核对日期并确认。`, card: {
          id, title: "选择提醒事项", amountMinor: null, workspaceType: "personal", simulation: state,
        } };
      }
      if (decision?.kind === "reminder") {
        try {
          if (!frozenReminder.valid()) {
            done("reminder_stale");
            return { text: "提醒已变化，请重新发起操作。" };
          }
          if (decision.action === "copy" && decision.targetKind === "reference" && decision.targetTitle && decision.targetSource !== decision.targetTitle) {
            done("reminder_target");
            return { text: "没有匹配到单一提醒。请核对事项、日期和时间。" };
          }
          const target = decision.action === "copy" && decision.targetTitle ? { ...decision, targetKind: "explicit" as const } : decision;
          if (target.action !== "undo" && !reminder.targetMatches(workspace, initialScope, text, target, sentAt, target.action)) {
            done("reminder_target");
            if (target.action === "copy" && target.targetKind === "explicit" && frozenReminder.title && target.targetTitle !== frozenReminder.title &&
                text.includes(target.targetSource) && target.targetTitle && target.targetSource.includes(target.targetTitle)) {
              const originalEvidence = { ...target, targetKind: "reference" as const, targetTitle: undefined };
              const prepare = () => reminder.prepareCopy(workspace, initialScope, text, target.date, target.source, sentAt, true);
              if (reminder.targetMatches(workspace, initialScope, text, originalEvidence, sentAt, "copy") && prepare().ok) {
                const valid = () => active() && !hidden() && deps.gateway === gateway && frozenReminder.valid();
                clarifyCopy = title => {
                  if (!valid() || !frozenReminder.matchesTitle(title)) return null;
                  const prepared = prepare();
                  if (!prepared.ok) return null;
                  const id = deps.entryId();
                  const state: ScopedSimulation["state"] = { kind: "reminder", status: "pending", reminderAction: "copy", result: prepared.detail };
                  cards.set(id, { scope: initialScope, requestId, state, applyReminder: async () => {
                    const current = valid() ? prepare() : null;
                    return current?.ok ? current.apply() : { ok: false, text: "提醒已变化，请重新发起操作。" };
                  } });
                  return { id, title: "复制提醒", amountMinor: null, workspaceType: "personal", simulation: state };
                };
                return { text: "请回复要复制的原提醒完整名称，以核对事项。" };
              }
            }
            return { text: "没有匹配到单一提醒。请核对事项、日期和时间。" };
          }
          if (decision.action === "undo") {
            const prepared = reminder.prepareUndo(workspace, initialScope, text, decision.source);
            if (!prepared) return { text: "没有可撤销的提醒取消。" };
            const id = deps.entryId();
            const state: ScopedSimulation["state"] = { kind: "reminder", status: "pending", reminderAction: "undo", result: prepared.detail };
            cards.set(id, { scope: initialScope, requestId, state, applyReminder: async () => {
              return active() && !hidden() && deps.gateway === gateway && frozenReminder.valid() ? prepared.apply()
                : { ok: false, text: "当前状态已变化，请重新发起操作。" };
            } });
            done("reminder_proposal");
            return { text: "请核对要恢复的提醒。", card: { id, title: "恢复提醒", amountMinor: null,
              workspaceType: "personal", simulation: state } };
          }
          const title = { cancel: "取消提醒", copy: "复制提醒", reschedule: "改期提醒", snooze: "稍后提醒" }[decision.action];
          let prepared;
          if (decision.action === "cancel") {
            const original = reminder.cancellationTarget(workspace, initialScope, text, decision.source, sentAt, decision.targetKind);
            if (!original) {
              done("reminder_target");
              return { text: "没有匹配到单一提醒。请核对事项、日期和时间。" };
            }
            prepared = { ok: true as const, detail: `${original.date} ${original.time} · ${original.title}`,
              apply: () => reminder.cancelRecent(initialScope, original) };
          } else if (decision.action === "snooze") {
            prepared = reminder.prepareSnooze(workspace, initialScope, text, decision.source);
          } else {
            prepared = decision.action === "reschedule"
              ? reminder.prepareReschedule(workspace, initialScope, text, decision.time, decision.source, sentAt)
              : reminder.prepareCopy(workspace, initialScope, text, decision.date, decision.source, sentAt);
          }
          if (!prepared.ok) {
            done("reminder_evidence");
            return { text: prepared.text };
          }
          done("reminder_proposal");
          const apply = prepared.apply;
          const id = deps.entryId();
          const needsSelection = decision.targetKind === "reference" && !(decision.action === "copy" && decision.targetTitle);
          const valid = () => active() && !hidden() && deps.gateway === gateway && frozenReminder.valid();
          const state: ScopedSimulation["state"] = { status: "pending", kind: "reminder", result: `${title}：${prepared.detail}`,
            reminderAction: decision.action, reminderCandidate: needsSelection ? frozenReminder.description : undefined };
          if (needsSelection && !state.reminderCandidate) return { text: "请提供提醒的日期和事项名称。" };
          cards.set(id, { scope: initialScope, requestId, state, reminderSelectionValid: valid, applyReminder: async () => {
            if (!valid()) {
              return { ok: false, text: "提醒已变化，请重新发起操作。" };
            }
            return apply();
          } });
          return { text: needsSelection ? "你指的是哪条提醒？请选择对应事项，或取消后补充日期和名称。" : "请核对本机提醒和变更。", card: {
            id, title: needsSelection ? "选择提醒事项" : title, amountMinor: null, workspaceType: "personal", simulation: state,
          } satisfies StoredCard };
        } catch {
          done("reminder_storage");
          return { text: "无法核对提醒状态，请在日历查看。" };
        }
      }
      if (decision && decision.kind !== "tool") {
        done(decision.kind);
        if (decision.kind === "clarify" && (!decision.reason || decision.reason === "intent")) {
          return manualReminder("请补充要办理的事项。也可以手动设置财务提醒。");
        }
        return { text: decision.kind !== "clarify" ? "这次没有执行操作。" :
          decision.reason === "posting_change" ? "请打开对应记账回执或流水详情，再更正金额或撤销。" :
          decision.reason === "amount" ? "请明确一笔金额和币种，例如 12.50 元。" :
          decision.reason === "account" ? "请补充账户名称或四位尾号。记录还款时需写明付款账户和信用账户。" : "请补充要办理的事项、账户或金额。" };
      }
      call = decision?.call ?? null;
      if (decision?.kind === "tool" &&
          !hasAssistantProposalEvidence(decision.call, request.utterance, decision.source, references,
            request.recentAccountReference, decision.superseded)) {
        done("proposal_evidence");
        return { text: decision.call.name === "ledger.simulate" ? "请明确要演练的一笔金额和币种，例如 12.50 元。" :
          "请补充账户名称或四位尾号。记录还款时需写明付款账户和信用账户。本次没有读取账户。" };
      }
    }
    if (!call) {
      done("invalid");
      return manualReminder("这次没有得到有效的工具提案。也可以手动设置财务提醒。");
    }
    const runner = createAssistantToolExecution(context, () => active() ? context : { ...context, personal: false },
      (_, reference) => list().find(item => item.id === references.get(reference)) ?? null);
    const id = deps.entryId();
    if (semantic && call.name === "account.lookup") {
      const target = call;
      const state: ScopedSimulation["state"] = { status: "pending", kind: "account" };
      cards.set(id, { scope: initialScope, requestId, state, read: () => {
        if (hidden() || deps.gateway !== gateway) return null;
        const result = runner.execute(id, target);
        if (result.status !== "read") return null;
        recent = { scope: initialScope, accountId: references.get(target.arguments.reference)! };
        return `${result.account.name} · ${result.account.currency} · 当前个人账本`;
      } });
      done("pending");
      return { text: "请确认是否读取本机账户。", card: {
        id, title: "查看账户", amountMinor: null, workspaceType: "personal", simulation: state,
      } satisfies StoredCard };
    }
    const receipt = runner.execute(id, call);
    done(receipt.status === "refused" ? receipt.reason : receipt.status);
    if (receipt.status === "read" && call.name === "account.lookup") {
      recent = { scope: initialScope, accountId: references.get(call.arguments.reference)! };
      return { text: `${receipt.account.name} · ${receipt.account.currency} · 当前个人账本` };
    }
    if (receipt.status !== "preview") return { text: "请核对账户或模拟金额。" };
    const state: ScopedSimulation["state"] = { status: "pending" };
    cards.set(id, { scope: initialScope, requestId, state });
    return { text: "这是模拟操作，确认后会显示演练结果。", card: {
      id, title: "模拟记账", amountMinor: receipt.amountMinor, currency: "CNY", workspaceType: "personal", simulation: state,
    } satisfies StoredCard };
  }
  const resolveReminder = bindReminderResolution(cards, scope, deps.logger);
  return { handle, resolveReminder,
    resolve: (id: string, decision: "confirm" | "cancel") => resolveAssistantCard(cards, scope(), deps.logger, id, decision),
  };
}
