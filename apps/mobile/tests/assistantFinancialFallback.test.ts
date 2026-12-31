import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv, switchTo } from "./phase14ScanFixture";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";
import { join } from "node:path";

function gateway(answer: "timeout" | "clarify" | "none"): AiGatewayPort {
  const unused = () => err(domainError("gateway_failed", "unused"));
  return {
    async streamChat() { return unused(); },
    async extractVision() { return unused(); },
    async testModelConnection() { return unused(); },
    async *proposeAssistantTool() {
      if (answer === "timeout") {
        yield { type: "failure", reason: "timeout" };
        return;
      }
      yield { type: "start", transport: "json" };
      yield { type: "chunk", index: 0, text: JSON.stringify({ kind: answer }) };
      yield { type: "complete" };
    },
  };
}

it("offers a user-opened financial reminder on timeout, prefilled from the original voice text", async () => {
  const text = "听我明天订阅ChatGPT 100美金的档位";
  const env = openEnv(gateway("timeout"));
  boot(env.controller);
  const result = await env.controller.sendMessage(text);
  if (!("cards" in result)) throw new Error("Expected fallback response");
  const card = result.financialReminder;
  expect(card).toMatchObject({ title: "手动设置财务提醒" });
  expect(result.cards).toEqual([]);
  if (!card) throw new Error("Expected reminder button");
  expect(env.controller.localReminders("2026-12")).toEqual([]);
  const draft = env.controller.reminderDraft(card.id);
  expect(draft).toMatchObject({ financial: true, title: text, date: "2026-12-27", time: "09:00", suggestedTime: true });
  expect(env.controller.localReminders("2026-12")).toEqual([]);
  if (!draft) throw new Error("Expected editable draft");
  await expect(env.controller.saveReminder({ ...draft, category: "subscription" })).resolves.toMatchObject({ ok: true });
  await expect(env.controller.saveReminder(draft)).resolves.toMatchObject({ ok: false });
  expect(env.controller.localReminders("2026-12")).toMatchObject([{ title: text, time: "09:00", category: "subscription" }]);
  const db = openNodeSqlExecutor(join(env.dir, "ledger.db"));
  try {
    expect(db.getFirstSync("SELECT COUNT(*) AS count FROM recurring_rules")).toMatchObject({ count: 0 });
    expect(db.getFirstSync("SELECT COUNT(*) AS count FROM journal_entries")).toMatchObject({ count: 0 });
  } finally { db.closeSync(); }
});

it("leaves ambiguous dates empty and expires a clarification draft after switching away and back", async () => {
  const env = openEnv(gateway("clarify"));
  const { personalId, companyId } = boot(env.controller);
  const text = "看看明天或后天的订阅安排";
  const result = await env.controller.sendMessage(text);
  if (!("financialReminder" in result) || !result.financialReminder) throw new Error("Expected manual fallback button");
  const { id } = result.financialReminder;
  expect(env.controller.reminderDraft(id)).toMatchObject({ title: text, date: "", time: "" });
  switchTo(env.controller, companyId);
  switchTo(env.controller, personalId);
  expect(env.controller.reminderDraft(id)).toBeNull();
  expect(env.controller.localReminders("2026-12")).toEqual([]);
});

it("does not turn a model no-action decision into a reminder draft", async () => {
  const { controller } = openEnv(gateway("none"));
  boot(controller);
  await expect(controller.sendMessage("先别订阅")).resolves.toMatchObject({ cards: [] });
});

it("keeps an unverified source date as a separate manual action rather than accepting a model proposal", async () => {
  const claim = "明儿早上九点叫我核一下会员续费";
  const supplied = { action: "reminder.create", source: "明儿早上九点", title: "核一下会员续费", claim, commitment: "explicit" };
  const endpoint = { baseUrl: "https://provider.invalid/v3", apiKey: "fixture-key", model: "fixture" };
  const content = JSON.stringify(supplied);
  const frames = [
    { choices: [{ index: 0, delta: { content }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
  ].map(frame => "data: " + JSON.stringify(frame) + "\n\n").join("") + "data: [DONE]\n\n";
  const semantic = createOpenAiGateway({ logger: { info() {}, warn() {}, error() {} },
    chat: { ...endpoint, assistantToolMode: "json-stream" }, vision: endpoint,
    fetchFn: async () => new Response(frames, { headers: { "content-type": "text/event-stream" } }),
  });
  const { controller } = openEnv(semantic);
  boot(controller);
  const reply = await controller.sendMessage(claim);
  expect(reply).toMatchObject({ cards: [], financialReminder: { title: "手动设置财务提醒" } });
  if (!("financialReminder" in reply) || !reply.financialReminder) throw new Error("Expected manual entry");
  expect(controller.reminderDraft(reply.financialReminder.id)).toMatchObject({ title: claim, date: "", time: "" });
  expect(controller.localReminders("2026-12")).toEqual([]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});


it("saves a clearly requested date-only renewal reminder with the local suggested time and no financial writes", async () => {
  const claim = "明天续费提醒";
  const endpoint = { baseUrl: "https://provider.invalid/v3", apiKey: "fixture-key", model: "fixture" };
  const content = JSON.stringify({ action: "reminder.create", source: "明天", title: "续费", claim, commitment: "explicit" });
  const semantic = createOpenAiGateway({ logger: { info() {}, warn() {}, error() {} },
    chat: { ...endpoint, assistantToolMode: "json-stream" }, vision: endpoint,
    fetchFn: async () => new Response(
      "data: " + JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    ),
  });
  const { controller } = openEnv(semantic);
  boot(controller);
  await expect(controller.sendMessage(claim)).resolves.toMatchObject({ text: expect.stringContaining("已保存提醒") });
  expect(controller.localReminders("2026-12")).toMatchObject([{ title: "续费", date: "2026-12-27", time: "09:00" }]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("keeps an unverified renewal reminder manual when the model rewrites an otherwise clear request", async () => {
  const claim = "到明天早上九点，记得叫我看看订阅扣款";
  const endpoint = { baseUrl: "https://provider.invalid/v3", apiKey: "fixture-key", model: "fixture" };
  const candidate = { action: "reminder.create", source: "明天早上九点", title: "查看订阅扣款", claim, commitment: "explicit" };
  const gateway = createOpenAiGateway({ logger: { info() {}, warn() {}, error() {} },
    chat: { ...endpoint, assistantToolMode: "json" }, vision: endpoint,
    fetchFn: async () => Response.json({ choices: [{
      finish_reason: "stop", message: { content: JSON.stringify(candidate) },
    }] }),
  });
  const { controller } = openEnv(gateway);
  boot(controller);
  const reply = await controller.sendMessage(claim);
  expect(reply).toMatchObject({ cards: [], financialReminder: { title: "手动设置财务提醒" } });
  if (!("financialReminder" in reply) || !reply.financialReminder) throw new Error("Expected manual reminder");
  expect(controller.reminderDraft(reply.financialReminder.id)).toMatchObject({ title: claim, date: "2026-12-27", time: "09:00" });
  expect(controller.localReminders("2026-12")).toEqual([]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});
