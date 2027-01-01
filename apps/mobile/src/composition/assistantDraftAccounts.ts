import type { CurrencyCode, Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";

export function draftAccounts(deps: AppControllerDeps, workspace: Workspace, direction: "income" | "expense",
  currency: CurrencyCode, accountHint?: string): { paymentAccountId: string; categoryAccountId: string } {
  const listed = deps.store.listAccounts(deps.actor, workspace.id);
  const accounts = listed.ok ? listed.value.filter(account => account.archivedAt === null && account.currency === currency) : [];
  const categoryAccountId = accounts.find(account => !account.includeInNetWorth &&
    account.name === (direction === "income" ? "日常收入" : "日常支出"))?.id ?? "";
  const hint = accountHint?.replace(/\s+/g, "");
  const matches = hint ? accounts.filter(account => {
    if (!account.includeInNetWorth || account.groupKind !== "liquid") return false;
    const profile = deps.store.readAccountProfile(deps.actor, account.id);
    const name = account.name.replace(/\s+/g, "");
    const tail = profile.ok ? profile.value.cardLast4 : null;
    return hint === name || (tail !== null && hint === name + tail);
  }) : [];
  return { paymentAccountId: matches.length === 1 ? matches[0]?.id ?? "" : "", categoryAccountId };
}

export function validDraftDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function draftMatchesStatement(text: string, date: string, direction: "income" | "expense", workspace: Workspace, today: string): boolean {
  const income = /收到|到账|入账收入|收取/.test(text) && !/退款|退回|转账|划转/.test(text);
  const personalPay = workspace.type === "personal" && /(?:我的|我.+)工资/.test(text) &&
    !/发放|发工资|代发|支付|扣|支出/.test(text);
  const payrollPaid = /发放工资|发工资|代发工资|支付工资/.test(text);
  if (payrollPaid && !income && direction !== "expense") return false;
  if ((income || personalPay) && direction !== "income") return false;
  const explicit = text.match(/\d{4}-\d{2}-\d{2}/g);
  if (explicit) return explicit.includes(date);
  const chinese = [...text.matchAll(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]/g)];
  if (chinese.length) return chinese.some(([,year,month,day]) =>
    date === `${year ?? today.slice(0,4)}-${month?.padStart(2,"0")}-${day?.padStart(2,"0")}`);
  const relative = text.match(/(这个月|本月|上个月|上月)(\d{1,2})[日号]/);
  if (relative) {
    const month = new Date(today.slice(0,7) + "-01T00:00:00Z");
    if (relative[1]?.startsWith("上")) month.setUTCMonth(month.getUTCMonth() - 1);
    return date === month.toISOString().slice(0,7) + "-" + relative[2]?.padStart(2,"0");
  }
  return true;
}
