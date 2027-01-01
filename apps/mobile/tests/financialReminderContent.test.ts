import { expect, it } from "vitest";
import { loadAiConfig, saveAiConfig } from "../src/adapters/secrets/aiConfigStore";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv } from "./phase14ScanFixture";

const logger = { info() {}, warn() {}, error() {} };
const ark = { model: "kimi-k3.2-flash", baseUrl: "https://ark.cn-beijing.volces.com/api/plan/v3", apiKey: "fixture-key" };
const sse = (content: object) => new Response(
  "data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: JSON.stringify(content) }, finish_reason: "stop" }] })
    + "\n\ndata: [DONE]\n\n",
  { headers: { "content-type": "text/event-stream" } },
);

it.each([
  ["听我明天订阅ChatGPT 100美金的档位", "订阅ChatGPT", "听我订阅ChatGPT 100美金的档位"],
  ["帮我明天核对 USD 100 的 ChatGPT 续费", "ChatGPT 续费", "帮我核对 USD 100 的 ChatGPT 续费"],
  ["明天核对 ChatGPT 的一百美元", "核对 ChatGPT", "核对 ChatGPT 的一百美元"],
])("keeps pricing in either position from the user transcript: %s", async (claim, title, retained) => {
  const endpoint = { ...ark, baseUrl: "https://fixture.invalid/v3" };
  const follow = "把刚才那条改到下午三点";
  const replies = [
    { action: "reminder.create", source: "明天", title, claim, commitment: "explicit" },
    { action: "reminder.create", source: "明天", title: claim.slice(claim.indexOf("明天") + 2).trim(),
      claim, commitment: "explicit" },
    { action: "reminder.reschedule", source: "下午三点", targetSource: "刚才那条" },
  ];
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode: "json-stream" }, vision: endpoint,
    fetchFn: async () => sse(replies.shift() ?? { action: "none" }) });
  const { controller } = openEnv(gateway);
  boot(controller);
  await controller.sendMessage(claim);
  const [original] = controller.localReminders("2026-12");
  expect(original).toMatchObject({ title: retained, time: "09:00" });
  const duplicate = await controller.sendMessage(claim);
  if ("cards" in duplicate && duplicate.cards[0]?.reminderAction === "create") {
    expect(await controller.resolveAssistantReminder(duplicate.cards[0].id, "confirm")).toBe("confirmed");
  }
  expect(controller.localReminders("2026-12")).toEqual([expect.objectContaining({ id: original?.id, title: retained })]);
  const reschedule = await controller.sendMessage(follow);
  if (!("cards" in reschedule) || !reschedule.cards[0]) throw new Error("Missing recent reminder selection");
  const card = reschedule.cards[0];
  expect(card.reminderCandidate).toContain(retained);
  await controller.resolveAssistantReminder(card.id, "select");
  expect(await controller.resolveAssistantReminder(card.id, "confirm")).toBe("confirmed");
  expect(controller.localReminders("2026-12")).toEqual([expect.objectContaining({ id: original?.id, title: retained, time: "15:00" })]);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it.each([
  ["json-stream", true, ark.model, ark.baseUrl, true],
  ["json-stream", false, ark.model, ark.baseUrl, false],
  ["json-stream", true, "other-model", ark.baseUrl, false],
  ["json-stream", true, ark.model, "https://other.invalid/api/plan/v3", false],
  ["json", true, ark.model, ark.baseUrl, false],
] as const)("sends low thinking only when selected for eligible Kimi streaming (%s, %s, %s, %s)", async (
  assistantToolMode, low, model, baseUrl, expected,
) => {
  const endpoint = { ...ark, model, baseUrl };
  let recorded: Record<string, unknown> = {};
  const gateway = createOpenAiGateway({ logger, chat: { ...endpoint, assistantToolMode,
    assistantToolReasoning: low ? "low" : "default" },
  vision: endpoint, fetchFn: async (_url, init) => {
    recorded = JSON.parse(init.body);
    return assistantToolMode === "json-stream" ? sse({ action: "none" }) :
      Response.json({ choices: [{ finish_reason: "stop", message: { content: '{"action":"none"}' } }] });
  } });
  const { controller } = openEnv(gateway);
  boot(controller);
  await controller.sendMessage("请看看账本信息");
  expect(recorded.stream).toBe(assistantToolMode === "json-stream");
  expect(recorded.reasoning_effort).toBe(expected ? "low" : undefined);
  expect(recorded).not.toHaveProperty("thinking");
});

it("round-trips the explicit Ark tool reasoning setting without changing legacy configurations", async () => {
  const stored = new Map<string, string>();
  const secrets = {
    async getSecret(key: string) { return stored.get(key) ?? null; },
    async setSecret(key: string, value: string) { stored.set(key, value); },
    async deleteSecret(key: string) { stored.delete(key); },
  };
  const config = { chat: { ...ark, assistantToolMode: "json-stream" as const }, vision: ark };
  await saveAiConfig(secrets, config, logger, "fixture-legacy-settings");
  expect(await loadAiConfig(secrets)).toEqual({ ok: true, value: config });
  const selected = { ...config, chat: { ...config.chat, assistantToolReasoning: "low" as const } };
  await saveAiConfig(secrets, selected, logger, "fixture-selected-settings");
  expect(await loadAiConfig(secrets)).toEqual({ ok: true, value: selected });
});
