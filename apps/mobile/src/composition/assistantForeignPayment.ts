import { BANK_PRESETS, minorScale, parseDecimalToMinor, type CurrencyCode, type Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";

const currencyNames: Readonly<Record<string, CurrencyCode>> = {
  USD: "USD", 美元: "USD", 美金: "USD", "$": "USD", "US$": "USD",
  HKD: "HKD", 港币: "HKD", 港元: "HKD", CNY: "CNY", 人民币: "CNY", 元: "CNY",
  EUR: "EUR", 欧元: "EUR", GBP: "GBP", 英镑: "GBP", SGD: "SGD", 新币: "SGD", 新加坡元: "SGD",
  JPY: "JPY", 日元: "JPY", 日币: "JPY",
};
const currencyWords = "人民币|新加坡元|港币|港元|美元|美金|欧元|英镑|新币|日元|日币|USD|HKD|CNY|EUR|GBP|SGD|JPY|元";
const decimal = "\\d+(?:\\.\\d{1,2})?";
function code(name: string | undefined) { return name ? currencyNames[name.toUpperCase()] : undefined; }

const currencyNotation = new RegExp(`(?:${currencyWords}|\\p{Sc})`, "iu");
export function hasForeignUnit(text: string): boolean {
  return [...text.normalize("NFKC").matchAll(new RegExp(currencyWords + "|\\p{Sc}", "giu"))]
    .some(match => code(match[0]) !== "CNY" && match[0] !== "¥");
}
export function hasCurrencyNotation(text: string): boolean {
  return currencyNotation.test(text.normalize("NFKC"));
}

export function describesUnsettledPayment(text: string): boolean {
  return /提醒|打算|计划|如果|假设|能否|要不要|多少钱|没付|未付|没扣款|未扣款|尚未扣款|不记|别记|不要记|将要|将用|将扣款|将支付|下次|明天/.test(text);
}

export function explicitForeignPayment(text: string, now: string) {
  const actualPattern = new RegExp(`(?:实扣(?:了)?|扣了|实际支付(?:了)?|扣款为)\\s*(${decimal})\\s*(${currencyWords})`, "gi");
  const actuals = [...text.matchAll(actualPattern)].filter(match => code(match[2]));
  const prices = [...text.replace(actualPattern, "").matchAll(new RegExp(
    `(US\\$|\\$)\\s*(${decimal})|(${decimal})\\s*(${currencyWords}|\\$)`, "gi",
  ))].filter(match => code(match[1] ?? match[4]));
  const statedSettlement = [...text.matchAll(new RegExp(
    `(?:支付|实扣|扣款|扣了)(?:的是|是|了|用)?\\s*(${currencyWords})|(${currencyWords})(?:卡)?\\s*(?:支付|结算|扣款)`, "gi",
  ))].flatMap(match => code(match[1] ?? match[2]) ?? []);
  const settlement = [...new Set([...statedSettlement, ...actuals.flatMap(match => code(match[2]) ?? [])])];
  const requested = /记账|记一笔|记录到流水|记到流水|帮我记|记下来|记一下/.test(text);
  const paid = /支出|花了|消费|支付|扣了|扣款|实扣/.test(text);
  if (prices.length !== 1 || settlement.length !== 1 || actuals.length > 1 || !requested || !paid ||
      describesUnsettledPayment(text)) return null;
  const price = prices[0];
  const currency = code(price?.[1] ?? price?.[4]);
  const paymentCurrency = settlement[0];
  if (!currency || !paymentCurrency || currency === paymentCurrency) return null;
  const amountMinor = parseDecimalToMinor(price?.[2] ?? price?.[3] ?? "", minorScale(currency));
  if (!amountMinor) return null;
  const date = new Date(now);
  const local = (value: number) => String(value).padStart(2, "0");
  const txDate = /今天|今日/.test(text) && Number.isFinite(date.valueOf())
    ? `${date.getFullYear()}-${local(date.getMonth() + 1)}-${local(date.getDate())}` : null;
  const stated = actuals.length === 1
    ? parseDecimalToMinor(actuals[0]?.[1] ?? "", minorScale(paymentCurrency)) ?? undefined : undefined;
  return { currency, amountMinor, paymentCurrency, txDate, stated };
}

function compact(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

export function foreignPaymentAccount(deps: AppControllerDeps, workspace: Workspace, currency: CurrencyCode, text: string): string {
  const listed = deps.store.listAccounts(deps.actor, workspace.id);
  if (!listed.ok) return "";
  const normalized = compact(text);
  const matches = listed.value.filter(account => {
    if (!account.includeInNetWorth || account.groupKind !== "liquid" || account.archivedAt !== null || account.currency !== currency) return false;
    const profile = deps.store.readAccountProfile(deps.actor, account.id);
    const preset = profile.ok ? BANK_PRESETS.find(item => item.code === profile.value.bankPresetCode) : undefined;
    const names = [account.name, ...(preset ? [preset.name, ...preset.aliases] : [])].map(compact).filter(name => name.length >= 3 || /[\u4e00-\u9fff]/.test(name));
    return names.some(name => normalized.includes(name));
  });
  const tails = [...text.matchAll(/(?:尾号|末四位|后四位)\s*(\d{4})(?!\d)/g)];
  if (tails.length > 1) return "";
  const selected = tails.length === 0 ? matches : matches.filter(account => {
    const profile = deps.store.readAccountProfile(deps.actor, account.id);
    return profile.ok && profile.value.cardLast4 === tails[0]?.[1];
  });
  return selected.length === 1 ? selected[0]?.id ?? "" : "";
}
