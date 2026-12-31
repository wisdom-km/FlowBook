import {
  parseIsoDate, periodDateRange, selectionFor, shiftPersonalPeriod, type Account, type FinancePeriod,
  type FinanceProposal, type Workspace,
} from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import type { AssistantTurnReply } from "./chatThread";
import { readAssistantFinance, type AssistantFinanceQuery } from "./assistantFinanceRead";
import { financeDay } from "./controllerSupport";
import { renderFinanceRead } from "./assistantFinanceView";

interface Completed {
  readonly scope: string;
  readonly query: AssistantFinanceQuery;
  readonly period?: FinancePeriod;
}

function monthIndex(value: string): number {
  const chinese = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
  return /^\d{1,2}$/.test(value) ? Number(value) : chinese.indexOf(value);
}

function monthsIn(text: string, defaultYear: string): readonly string[] {
  return [...text.matchAll(/(?:(\d{4})\s*年\s*)?(?<![\d零一二三四五六七八九十])(0?[1-9]|1[0-2]|十[一二]?|[一二三四五六七八九])\s*月(?!\s*\d+\s*[日号])/g)]
    .map(match => `${match[1] ?? defaultYear}-${String(monthIndex(match[2]!)).padStart(2, "0")}`);
}

function financeRange(decision: FinanceProposal, text: string, today: string, previous?: AssistantFinanceQuery) {
  const year = today.slice(0, 4);
  const months = [...new Set(monthsIn(text.normalize("NFKC"), year))];
  if (decision.startDate && decision.endDate) {
    if (!text.includes(decision.startDate) || !text.includes(decision.endDate)) return null;
    return { start: decision.startDate, end: decision.endDate };
  }
  if (months.length > 1) return null;
  const base = selectionFor(today, decision.period === "current_year" ? "year" : "month");
  const shift = decision.period === "previous_month" ? -1 : decision.period === "next_month" ? 1 : 0;
  const relative = periodDateRange(shift ? shiftPersonalPeriod(base, shift) : base);
  const quote = decision.periodSource;
  if (quote && !text.includes(quote)) return null;
  const explicit = months[0] ?? (decision.month && text.includes(decision.month) ? decision.month : undefined);
  if (explicit) {
    if (decision.month && decision.month !== explicit) return null;
    const month = periodDateRange(selectionFor(explicit + "-01", "month"));
    return { start: month.startDate, end: month.endDate };
  }
  if (decision.month) {
    if (!quote || !decision.period || decision.period === "range" || decision.period === "current_year" ||
        !parseIsoDate(decision.month + "-01").ok || relative.startDate.slice(0, 7) !== decision.month) return null;
  }
  if (!decision.period && previous && previous.kind !== "balances") return { start: previous.start, end: previous.end };
  return { start: relative.startDate, end: relative.endDate };
}

function accountIdsFor(decision: FinanceProposal, text: string, refs: ReadonlyMap<string, string>, accounts: readonly Account[],
  previous?: AssistantFinanceQuery) {
  if (text.includes("【同名账户待核对】") || text.includes("【尾号待核对】")) return null;
  const mentioned = new Set(text.match(/\bA[1-9]\d{0,3}\b/g) ?? []);
  const proposed = [decision.accountRef, decision.secondAccountRef].filter((ref): ref is string => ref !== undefined);
  if ([...mentioned].some(ref => !proposed.includes(ref))) return null;
  if (proposed.length) {
    const candidates = proposed.map(ref => refs.get(ref));
    if (candidates.some((id, index) => !id || !accounts.some(account => account.id === id) ||
      (!mentioned.has(proposed[index]!) && !previous?.accountIds?.includes(id)))) return null;
    return candidates as string[];
  }
  if (decision.accountTitle) {
    if (!text.includes(decision.accountTitle)) return null;
    const matches = accounts.filter(account => account.name === decision.accountTitle);
    return matches.length === 1 ? [matches[0]!.id] : null;
  }
  return undefined;
}

export function bindAssistantFinance(deps: AppControllerDeps) {
  let last: Completed | undefined;
  return {
    clear() { last = undefined; },
    tailOf(id: string) {
      const profile = deps.store.readAccountProfile(deps.actor, id);
      return profile.ok ? profile.value.cardLast4 : null;
    },
    recent(scope: string) {
      return last?.scope === scope ? { queryKind: last.query.kind, period: last.period } : undefined;
    },
    read(decision: FinanceProposal, text: string, workspace: Workspace, scope: string,
      refs: ReadonlyMap<string, string>, accounts: readonly Account[], sentAt: string): AssistantTurnReply {
      const previous = last;
      last = undefined;
      if (decision.source !== text) return { text: "请明确本次要查询的账户、日期或范围。" };
      const earlier = decision.continuation && previous?.scope === scope && previous.query.kind === decision.queryKind ? previous.query : undefined;
      if (decision.continuation && !earlier) return { text: "没有可承接的同账本查询，请重新指定查询内容。" };
      const resolved = accountIdsFor(decision, text, refs, accounts, earlier);
      if (resolved === null) return { text: "请核对账户名称或补充卡片尾号。" };
      const accountIds = decision.scope === "all" ? undefined : resolved ?? earlier?.accountIds;
      if (decision.queryKind === "balances" && !accountIds && decision.scope !== "all") {
        return { text: "请指定一张卡或补充尾号。需要合看时可明确查询全部个人账户。" };
      }
      const currency = decision.currency ?? earlier?.currency;
      const page = decision.page;
      const today = financeDay(sentAt, workspace.type);
      let query: AssistantFinanceQuery;
      if (decision.queryKind === "balances") {
        query = { kind: "balances", accountIds, currency, page };
      } else {
        const range = financeRange(decision, text, today, earlier);
        if (!range) return { text: "请明确需要查询的月份或起止日期。" };
        if (decision.queryKind === "bills") {
          const listed = decision.categoryTitle ? deps.store.listCategories(deps.actor, workspace.id) : undefined;
          const matching = listed?.ok ? listed.value.filter(category => category.name === decision.categoryTitle) : [];
          if (decision.categoryTitle && (!text.includes(decision.categoryTitle) || matching.length !== 1)) {
            return { text: "请核对要筛选的账单分类。" };
          }
          query = { kind: "bills", ...range, accountIds, currency, page,
            categoryId: matching[0]?.id ?? (earlier?.kind === "bills" ? earlier.categoryId : undefined) };
        } else {
          if (decision.subscriptionTitle && !text.includes(decision.subscriptionTitle)) return { text: "请提供完整订阅名称。" };
          query = { kind: "subscriptions", ...range, accountIds, currency, page,
            name: decision.subscriptionTitle ?? (earlier?.kind === "subscriptions" ? earlier.name : undefined) };
        }
      }
      let result;
      try {
        result = readAssistantFinance({ store: deps.store, actor: deps.actor, workspace, today }, query);
      } catch {
        return { text: "本机账本读取失败，请重试。" };
      }
      if (result.kind === "unavailable") return { text: "无法核对当前个人账本的查询范围。请确认后重试。" };
      last = { scope, query, period: decision.period };
      return { text: "已读取本机账本。", financeRead: renderFinanceRead(result) };
    },
  };
}
