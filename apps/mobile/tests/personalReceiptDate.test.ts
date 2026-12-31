import { expect, it, vi } from "vitest";
import { createOpenAiGateway } from "../src/adapters/ai/openAiGateway";
import { boot, openEnv } from "./phase14ScanFixture";

const endpoint = { baseUrl: "https://provider.invalid/v3", apiKey: "fixture-key", model: "fixture" };
const logger = { info() {}, warn() {}, error() {} };
const image = { mimeType: "image/png", base64: "RklYVFVSRQ==" } as const;

it.each(["今天", "2027-02-29", null])("requires a valid personal receipt date before creating a draft (%s)", async txDate => {
  const gateway = createOpenAiGateway({ logger, chat: endpoint, vision: endpoint, fetchFn: async () => Response.json({
    choices: [{ message: { content: JSON.stringify({
      docType: "receipt", direction: "expense", txDate, amountMinor: 900, currency: "CNY",
      merchant: "合成商户", categoryHint: "餐饮", suggestedWorkspaceType: "personal",
    }) } }],
  }) });
  const { controller } = openEnv(gateway);
  boot(controller);
  await expect(controller.scanReceiptPhotos([{ ...image, uri: "content://fixture/receipt" }])).resolves.toMatchObject({ ok: false });
  expect(controller.homeStrip().confirmCount).toBe(0);
  expect(controller.searchLedger("", "all")).toEqual({ ok: true, days: [] });
});

it("uses local context for personal receipt recognition without guessing the transaction date", async () => {
  vi.stubEnv("TZ", "Asia/Shanghai");
  try {
    const instructions: string[] = [];
    const gateway = createOpenAiGateway({ logger, chat: endpoint, vision: endpoint, now: () => Date.parse("2026-12-31T16:30:00Z"),
      fetchFn: async (_url, init) => {
        instructions.push(JSON.parse(init.body).messages[0].content[0].text);
        return Response.json({ choices: [{ message: { content: "{}" } }] });
      } });
    await gateway.extractVision({ requestId: "fixture-personal", schema: "personal", image });
    await gateway.extractVision({ requestId: "fixture-company", schema: "company", image });
    expect(instructions[0]).toContain("2027-01-01");
    expect(instructions[0]).toContain("日期无法从票据确定时返回 null");
    expect(instructions[0]).not.toContain("图片未标日期时用");
    expect(instructions[1]).not.toContain("2027-01-01");
  } finally {
    vi.unstubAllEnvs();
  }
});
