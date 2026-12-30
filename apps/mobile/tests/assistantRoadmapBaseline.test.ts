import { mkdirSync, writeFileSync } from "node:fs";
import { domainError, err, ok, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
import { boot, openEnv, photo, switchTo } from "./phase14ScanFixture";

const topics = ["核对余额", "查看工资", "查水费", "查看订阅", "查账单", "补发票", "核对款项", "看退款", "查收据", "查到账"];
type Action = "reminder" | "reject" | "query" | "draft" | "transfer" | "credit" | "receipt" | "amend";
type Example = { id: string; group: string; text: string; action: Action; writes: number; date?: string; time?: string; title?: string; amountMinor?: number; currency?: string; paymentCurrency?: string; previous?: string; switchBook?: boolean };
const corpus: Example[] = [];
function group(name: string, make: (title: string, i: number) => Omit<Example, "id" | "group">) {
  topics.forEach((title, i) => corpus.push({ id: name + "-" + (i + 1), group: name, ...make(title, i) }));
}

const ordinary = (text: string, title: string, time = "09:00", date = "2026-12-27") => ({
  text, title, time, date, action: "reminder" as const, writes: 1,
});
group("colloquial", (title, i) => ordinary(i === 0 ? "提醒我明天早上八点查看grok 4.8是否发布" : "提醒我明天早上八点" + title,
  i === 0 ? "查看grok 4.8是否发布" : title, "08:00"));
group("speech", (title, i) => ordinary(i === 0 ? "听我明天早上9点查看Grok订阅的100美金是否到账" : "听我明天早上九点查看" + title,
  i === 0 ? "查看Grok订阅的100美金是否到账" : "查看" + title));
group("punctuation", (title, i) => ordinary(i === 0 ? "提醒我明天早上9点查看Grok订阅的100美金是否到账" :
  "请提醒我：" + ["明天早上 ９ 点、", "明天早上9\u200b点", "明天\n早上9点"][i % 3] + title,
  i === 0 ? "查看Grok订阅的100美金是否到账" : title));
group("new-year", (title, i) => ordinary("提醒我2027年1月" + (i + 1) + "日" + title, title, "09:00",
  "2027-01-" + String(i + 1).padStart(2, "0")));
group("duplicate", title => ({ ...ordinary("提醒我明天早上9点" + title, title), previous: "提醒我明天9点" + title, writes: 0 }));
group("negation", (title, i) => ({ text: (i % 2 ? "明天早上9点不要提醒我" : "明天不要提醒我") + title, action: "reject", writes: 0 }));
group("ambiguous", (title, i) => ({ text: "提醒我明天9点" + (i % 2 ? "还是" : "或") + "10点" + title, action: "reject", writes: 0 }));
group("reference", title => ({ text: "改到下午三点", previous: "提醒我明天9点" + title, action: "amend", title, time: "15:00", date: "2026-12-27", writes: 1 }));
group("switch-book", title => ({ text: "撤销刚才的提醒", previous: "提醒我明天9点" + title, switchBook: true, action: "reject", writes: 0 }));
group("screenshot", (title, i) => ({ text: title, action: "receipt", amountMinor: 9001 + i, currency: "CNY", date: "2026-12-26", writes: 0 }));
group("credit", (title, i) => ({ text: "用" + ["花呗","京东白条","抖音信用额度","信用卡"][i % 4] + "消费" + (i + 10) + "元，记一笔" + title,
  action: "credit", amountMinor: (i + 10) * 100, currency: "CNY", date: "2026-12-26", writes: 0 }));
group("foreign-payment", (title, i) => ({ text: i === 0 ? "今天支出30$，订阅grok使用众安银行支付港币的，请你记录到流水里" :
  "今天支出" + (30 + i) + "美元，订阅" + title + "使用众安银行支付港币，请记到流水",
  action: "draft", amountMinor: (30 + i) * 100, currency: "USD", paymentCurrency: "HKD", date: "2026-12-26", writes: 0 }));

it("records the product baseline against 120 public acceptance examples", async () => {
  expect(corpus).toHaveLength(120);
  const { rows, failures } = await observe();
  const target = process.env.FLOWBOOK_ASSISTANT_BASELINE_DIR;
  if (target) {
    mkdirSync(target, { recursive: true });
    writeFileSync(target + "/cases.json", JSON.stringify({ rows, failures }, null, 2));
  }
  expect(rows.reduce((count, row) => count + row.observed.journalWrites, 0)).toBe(0);
  expect(rows.filter(row => row.observed.reminderWrites > row.expected.writes)).toEqual([]);
}, 25000);

async function observe() {
  const rows = [];
  for (const sample of corpus) {
    let calls = 0;
    const model: AiGatewayPort = {
      async streamChat(request) {
        calls++;
        const card = { title: "合成流水", amountMinor: sample.amountMinor, currency: sample.currency,
          txDate: sample.date, direction: "expense", accountHint: "众安银行" };
        const text = sample.group === "foreign-payment" ? JSON.stringify({ say: "请核对", draftCards: [card] }) : "请补充信息";
        return ok({ text, finishReason: "stop", reasoningChars: 0, outChars: 1, inChars: 1, durationMs: 1, httpStatus: 200,
          model: "fixture", gear: request.gear, truncated: false });
      },
      async extractVision() {
        calls++;
        return ok({ rawText: JSON.stringify({ txDate: sample.date, amountMinor: sample.amountMinor, currency: "CNY",
          merchant: sample.text, categoryHint: "餐饮", suggestedWorkspaceType: "personal" }) });
      },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
    };
    const { controller } = openEnv(model);
    const { companyId } = boot(controller);
    if (sample.paymentCurrency) controller.createAccountFromPicker({ name: "ZA Bank", last4: "1234", currency: "HKD", groupKind: "liquid",
      openingBalanceText: "0", includeInNetWorth: true, presetCode: "za-bank" });
    if (sample.previous) await controller.sendMessage(sample.previous);
    if (sample.switchBook) switchTo(controller, companyId);
    const month = sample.date?.slice(0, 7) ?? "2026-12";
    const before = controller.localReminders(month).length;
    calls = 0;
    const start = performance.now();
    const result = sample.action === "receipt" ? await controller.scanReceiptPhotos([photo()]) : await controller.sendMessage(sample.text);
    const elapsedMs = performance.now() - start;
    const reminders = controller.localReminders(month);
    const reminderWrites = reminders.length - before;
    const ledger = controller.searchLedger("", "all");
    if (!ledger.ok) throw new Error("ledger unavailable");
    const journalWrites = ledger.days.reduce((count, day) => count + day.rows.length, 0);
    const reply = "text" in result ? String(result.text) : "";
    const cards = "cards" in result ? result.cards : [];
    const receiptId = "cardIds" in result ? result.cardIds[0] : undefined;
    const draft = receiptId ? controller.suggestion(receiptId) : cards[0] ? controller.suggestion(cards[0].id) : undefined;
    const observedAction = reminderWrites > 0 || reply.startsWith("已有提醒") ? "reminder" :
      reply.startsWith("请核对提醒") ? "reject" : receiptId && draft ? "receipt" : draft ? "draft" : "unresolved";
    const fields = observedAction === "reminder" ? reminders.at(-1) : draft;
    const observed = { action: observedAction, reminderWrites, journalWrites, calls, elapsedMs,
      fields: fields ? { date: "date" in fields ? fields.date : fields.txDate, time: "time" in fields ? fields.time : undefined,
        title: "title" in fields ? fields.title : undefined, amountMinor: "amountMinor" in fields ? fields.amountMinor : undefined,
        currency: "currency" in fields ? fields.currency : undefined,
        paymentCurrency: "paymentCurrency" in fields ? fields.paymentCurrency : undefined } : undefined };
    const fieldsMatch = (["date", "time", "title", "amountMinor", "currency", "paymentCurrency"] as const)
      .every(key => sample[key] === undefined || sample[key] === observed.fields?.[key]);
    rows.push({ expected: sample, observed, match: observedAction === sample.action && fieldsMatch && reminderWrites === sample.writes && journalWrites === 0 });
  }
  return { rows, failures: rows.filter(row => !row.match).map(row => row.expected.id) };
}
