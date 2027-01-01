import { type BillingCycle } from "@flowbook/core";
import type { FinanceReadView } from "../ui/model/financeReadView";
import { formatDisplayMoney } from "../ui/tokens/moneyFormat";
import type { readAssistantFinance } from "./assistantFinanceRead";

const cycles: Record<BillingCycle, string> = { weekly: "每周", monthly: "每月", quarterly: "每季", yearly: "每年", custom_days: "自定义周期" };
const amount = (value: number, currency: Parameters<typeof formatDisplayMoney>[1]) => formatDisplayMoney(value, currency, false);
type ReadResult = Exclude<ReturnType<typeof readAssistantFinance>, { kind: "unavailable" }>;

export function renderFinanceRead(result: ReadResult, tailOf: (id: string) => string | null): FinanceReadView {
  const paging = { page: result.page, pageCount: Math.max(1, Math.ceil(result.count / result.pageSize)) };
  if (result.kind === "balances") {
    return { ...paging, title: "个人账户余额", source: `本机账本 · 截至 ${result.asOf}`,
      facts: result.groups.map(group => result.liabilitiesOnly ? `欠款合计 ${amount(-group.amountMinor, group.currency)}`
        : `${result.includesDebt ? "分币种净额（已扣欠款）" : "分币种合计"} ${amount(group.amountMinor, group.currency)}`),
      rows: result.rows.map(row => {
        const tail = tailOf(row.id);
        const balance = `${row.groupKind === "liability" ? "欠款 " : ""}${amount(row.amountMinor, row.currency)}`;
        return { id: row.id, label: row.name, detail: "account",
          parts: tail ? [balance, `•••• ${tail}`] : [balance] };
      }),
    };
  }
  if (result.kind === "bills") {
    return { ...paging, title: "个人账单", source: [`本机已入账流水 · ${result.start} 至 ${result.end}`, result.category ?? "全部分类",
      result.accountNames?.join("、") ?? "全部账户"].join(" · "),
      facts: [
        `支出 ${amount(result.expenseMinor, result.currency)}`,
        `退款 ${amount(result.refundMinor, result.currency)}`,
        `净支出 ${amount(result.netExpenseMinor, result.currency)}`,
        `收入 ${amount(result.incomeMinor, result.currency)}`,
        ...result.categories.map(row => `${row.name} ${amount(row.amountMinor, result.currency)}`),
      ],
      rows: result.rows.map(row => ({ id: row.id, label: row.title, detail: "entry", parts: [
        row.date, row.native ? amount(row.native.amountMinor, row.native.currency) : amount(row.baseMinor, result.currency),
        ...(row.entryKind === "transfer" ? ["账户转账"] : []),
      ] })),
    };
  }
  return { ...paging, title: "个人订阅", source: `本机订阅计划 · ${result.start} 至 ${result.end}`,
    facts: result.totals.flatMap(group => [
      `月均折算 ${amount(group.monthlyMinor, group.currency)} · 年折算 ${amount(group.annualMinor, group.currency)}`,
      `期间计划 ${amount(group.dueMinor, group.currency)}${group.conditionalDueMinor ? ` · 另有待核对 ${amount(group.conditionalDueMinor, group.currency)}` : ""}`,
    ]),
    rows: result.rows.map(row => ({ id: row.id, label: row.name, parts: [
      `${cycles[row.billingCycle]}原价 ${amount(row.amountMinor, row.currency)}`,
      `下次计划 ${row.nextRunDate}${row.conditional ? " · 续费待核对" : ""}`,
      ...(row.trialEndDate ? [`试用截止 ${row.trialEndDate}`] : []),
      ...(row.amountLastRecordedMinor === null ? [] : [`最近实际记录 ${amount(row.amountLastRecordedMinor, row.currency)}`]),
      ...(row.converted ? [`月均汇率估算 ${amount(row.converted.monthlyMinor, row.converted.currency)} · ${row.converted.source} ${row.converted.date}`] : []),
    ] })),
  };
}
