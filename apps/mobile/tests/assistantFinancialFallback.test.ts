import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it } from "vitest";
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
  const [card] = result.cards;
  expect(card).toMatchObject({ reminderDraft: true, title: "手动设置财务提醒" });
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
  if (!("cards" in result) || !result.cards[0]) throw new Error("Expected manual fallback button");
  const { id } = result.cards[0];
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
