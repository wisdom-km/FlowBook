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
  readonly posted?: boolean;
  readonly recentAccounts: readonly string[];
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
  const normalized = text.normalize("NFKC");
  const relativeMonths = /(?:上|下)(?:一|个)?(?:个)?月|本月|(?:这|当)个月/g;
  const offsets = [...new Set([...normalized.matchAll(relativeMonths)].map(([phrase]) =>
    phrase!.startsWith("上") ? -1 : phrase!.startsWith("下") ? 1 : 0))];
  const months = [...new Set(monthsIn(normalized.replace(relativeMonths, " "), year))];
  if (decision.startDate && decision.endDate) {
    if (!text.includes(decision.startDate) || !text.includes(decision.endDate)) return null;
    return { start: decision.startDate, end: decision.endDate };
  }
  if (months.length > 1 || offsets.length > 1 || (months.length && offsets.length)) return null;
  const base = selectionFor(today, decision.period === "current_year" ? "year" : "month");
  const shift = decision.period === "previous_month" ? -1 : decision.period === "next_month" ? 1 : 0;
  if (offsets.length && decision.period && (decision.period === "current_year" || decision.period === "range" || offsets[0] !== shift)) return null;
  const offset = offsets[0] ?? shift;
  const relative = periodDateRange(offset ? shiftPersonalPeriod(base, offset) : base);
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
  if (!decision.period && !offsets.length && previous && previous.kind !== "balances") return { start: previous.start, end: previous.end };
  return { start: relative.startDate, end: relative.endDate };
}

function accountIdsFor(decision: FinanceProposal, text: string, refs: ReadonlyMap<string, string>, accounts: readonly Account[],
  previousAccounts: readonly string[]) {
  if (text.includes("【同名账户待核对】") || text.includes("【尾号待核对】")) return null;
  const mentioned = new Set(text.match(/\bA[1-9]\d{0,3}\b/g) ?? []);
  const proposed = [decision.accountRef, decision.secondAccountRef].filter((ref): ref is string => ref !== undefined);
  if ([...mentioned].some(ref => !proposed.includes(ref))) return null;
  if (proposed.length) {
    const candidates = proposed.map(ref => refs.get(ref));
    if (candidates.some((id, index) => !id || !accounts.some(account => account.id === id) ||
      (!mentioned.has(proposed[index]!) && !previousAccounts.includes(id)))) return null;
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
  const tailOf = (id: string) => {
    const profile = deps.store.readAccountProfile(deps.actor, id);
    return profile.ok ? profile.value.cardLast4 : null;
  };
  let last: Completed | undefined;
  let pendingAccountScope: string | undefined;
  return {
    clear() { last = undefined; pendingAccountScope = undefined; },
    accountClarification(scope: string) { pendingAccountScope = scope; last = undefined; },
    awaitingAccount(scope: string): boolean { return pendingAccountScope === scope; },
    tailOf,
    afterPosting(scope: string, accountIds: readonly string[]) {
      last = {scope, posted:true, query: {kind:"balances", accountIds}, recentAccounts: accountIds};
    },
    recent(scope: string) {
      return last?.scope === scope ? last : undefined;
    },
    read(decision: FinanceProposal, text: string, workspace: Workspace, scope: string,
      refs: ReadonlyMap<string, string>, accounts: readonly Account[], sentAt: string, previous: Completed | undefined): AssistantTurnReply {
      last = undefined;
      pendingAccountScope = undefined;
      if (decision.source !== text) return { text: "请明确本次要查询的账户、日期或范围。" };
      const priorQuery = previous?.scope === scope && previous.query.kind === decision.queryKind ? previous.query : undefined;
      // A repeated, exact account ID and a new period can carry the same bill filters.
      // Never use the two-card balance history to infer a billed account.
      const sameBillAccount = priorQuery?.kind === "bills" && priorQuery.accountIds?.length === 1 &&
        !!decision.period && !!decision.accountRef && !decision.secondAccountRef && !decision.accountTitle &&
        decision.scope !== "all" && refs.get(decision.accountRef) === priorQuery.accountIds[0];
      const earlier = decision.continuation || sameBillAccount ? priorQuery : undefined;
      const proposedPair = [decision.accountRef, decision.secondAccountRef].map(ref => ref && refs.get(ref));
      const recentPair = priorQuery?.kind === "balances" ? previous!.recentAccounts : [];
      const samePair = recentPair.length === 2 && recentPair.every(id => proposedPair.includes(id));
      const priorBalance = previous?.posted && priorQuery?.kind === "balances" &&
        decision.scope !== "all" && !decision.accountTitle;
      // A balance-to-bills follow-up may reuse only the account actually displayed in the last turn.
      const previousBalance = previous?.scope === scope && !previous.posted && previous.query.kind === "balances"
        ? previous.query.accountIds : undefined;
      const billContext = decision.queryKind === "bills" && previousBalance?.length === 1 &&
        decision.scope !== "all" && !decision.accountTitle && !decision.secondAccountRef &&
        (decision.continuation || (decision.accountRef && refs.get(decision.accountRef) === previousBalance[0]))
        ? previousBalance : undefined;
      const allowedAccounts = billContext ?? (earlier || samePair || priorBalance ? previous!.recentAccounts : []);
      const resolved = accountIdsFor(decision, text, refs, accounts, allowedAccounts);
      if (resolved === null) return { text: "请核对账户名称或补充卡片尾号。" };
      if (decision.queryKind === "account_identity") {
        const account = resolved?.length === 1 ? accounts.find(row => row.id === resolved[0]) : undefined;
        return account ? { text: "已核对本机账户。", financeRead: {
          title: "个人账户身份", source: "当前个人账本", facts: [], page: 1, pageCount: 1,
          rows: [{ id: account.id, label: account.name, parts: [account.currency], detail: "account" }],
        } } : { text: "请指定单个账户或卡片尾号。" };
      }
      if (decision.continuation && !earlier && !billContext && decision.scope !== "all" && (decision.queryKind !== "balances" || !resolved?.length)) {
        return { text: "没有可承接的同账本查询，请重新指定查询内容。" };
      }
      const implicitCategoryFollowup = priorQuery?.kind === "bills" && decision.queryKind === "bills" &&
        !!decision.categoryTitle && text.includes(decision.categoryTitle) && !decision.period && !decision.periodSource &&
        decision.month === priorQuery.start.slice(0, 7) && decision.month === priorQuery.end.slice(0, 7);
      const filters = implicitCategoryFollowup || priorBalance ? priorQuery : earlier;
      const accountIds = decision.scope === "all" ? undefined : resolved ?? billContext ?? filters?.accountIds;
      if (decision.queryKind === "balances" && !accountIds && decision.scope !== "all") {
        return { text: "请指定一张卡或补充尾号。需要合看时可明确查询全部个人账户。" };
      }
      const currency = decision.currency ?? filters?.currency;
      const page = decision.page;
      const today = financeDay(sentAt, workspace.type);
      let query: AssistantFinanceQuery;
      if (decision.queryKind === "balances") {
        query = { kind: "balances", accountIds, currency, page };
      } else {
        const rangeDecision = implicitCategoryFollowup ? { ...decision, month: undefined } : decision;
        const range = financeRange(rangeDecision, text, today, implicitCategoryFollowup ? priorQuery : earlier);
        if (!range) return { text: "请明确需要查询的月份或起止日期。" };
        if (decision.queryKind === "bills") {
          const listed = decision.categoryTitle ? deps.store.listCategories(deps.actor, workspace.id) : undefined;
          const available = listed?.ok ? listed.value : [];
          const matching = available.filter(category => category.name === decision.categoryTitle);
          if (decision.categoryTitle && (matching.length !== 1 ||
              (!text.includes(decision.categoryTitle) && (earlier?.kind !== "bills" || earlier.categoryId !== matching[0]?.id)))) {
            const choices = [...new Set(available.map(category => category.name))].slice(0, 8);
            return { text: choices.length ? `请用本机的完整分类名重新指定账单。可选：${choices.join("、")}。` : "请核对要筛选的账单分类。" };
          }
          query = { kind: "bills", ...range, accountIds, currency, page,
            categoryId: decision.categoryScope === "all" ? undefined
              : matching[0]?.id ?? (earlier?.kind === "bills" ? earlier.categoryId : undefined) };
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
      const recentAccounts = query.kind === "balances" && query.accountIds
        ? [...new Set([...query.accountIds, ...(previous?.query.kind === "balances" ? previous.recentAccounts : [])])].slice(0, 2)
        : query.accountIds ?? [];
      last = { scope, query, period: decision.period, recentAccounts };
      return { text: "已读取本机账本。", financeRead: renderFinanceRead(result, tailOf) };
    },
  };
}
