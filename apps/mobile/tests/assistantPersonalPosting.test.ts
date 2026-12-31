import { domainError, err, type AiGatewayPort } from "@flowbook/core";
import { expect, it, vi } from "vitest";
import { testGateway } from "../src/composition/testSpacePorts";
import { account, must, mustPost, openBooks, yes } from "./dailyBooksFixture";

interface PostingProposal {
  readonly direction: "income" | "expense";
  readonly directionSource: string;
  readonly amountMinor: number;
  readonly amountSource: string;
  readonly currency: string;
  readonly accountRef: string;
  readonly date?: string;
  readonly dateSource?: string;
  readonly description: string;
  readonly commitment: "explicit" | "uncertain";
  readonly settlement: "occurred";
  readonly scope: "single";
}

const paid = "2026-12-09用现金户实际付了12.50元买午餐，请帮我记一笔";
const expense: PostingProposal = {
  direction: "expense", directionSource: "实际付了", amountMinor: 1250, amountSource: "12.50元",
  currency: "CNY", accountRef: "A1", date: "2026-12-09", dateSource: "2026-12-09",
  description: "午餐", commitment: "explicit", settlement: "occurred", scope: "single",
};

function gateway(proposal: PostingProposal, mode: "native" | "json", release?: Promise<void>): AiGatewayPort {
  const fail = () => err(domainError("gateway_failed", "synthetic"));
  return {
    async verifyPersonalPosting({ text }) {
      // Independent test fixture, deliberately based on the known synthetic utterance rather than the proposal.
      if (text.includes("别记") || text.includes("假如")) return { verdict: "deny" };
      return { verdict: "allow", direction: text.includes("咨询费") ? "income" : "expense",
        intent: "record", settlement: "occurred", scope: "single", currency: "CNY" };
    },
    async streamChat() { return fail(); },
    async testModelConnection() { return fail(); },
    async extractVision() { return fail(); },
    async *proposeAssistantTool(request) {
      await release;
      const name = "ledger.post";
      const args = { ...proposal, source: request.text };
      yield { type: "start", transport: mode, ...(mode === "native" ? { name } : {}) };
      const payload = JSON.stringify(mode === "native" ? args : { name, arguments: args });
      yield { type: "chunk", index: 0, text: payload.slice(0, 24) };
      yield { type: "chunk", index: 1, text: payload.slice(24) };
      yield { type: "complete" };
    },
  };
}

function openPosting(proposal: PostingProposal, mode: "native" | "json" = "json", release?: Promise<void>) {
  return postingFixture(gateway(proposal, mode, release));
}

function postingFixture(port: AiGatewayPort) {
  const env = openBooks("2026-12-10T08:00:00Z", port);
  for (const [id, name] of [["daily-expense", "日常支出"], ["daily-income", "日常收入"]] as const) {
    must(env.store.createAccount(env.actor, account({ id, workspaceId: "ws-p", name, groupKind: "liquid",
      includeInNetWorth: false, openingBalanceMinor: 0, currency: "CNY" })));
  }
  return env;
}

it.each(["native", "json"] as const)("records independently verified single CNY spending via %s", async mode => {
  const { controller, actor, store } = openPosting(expense, mode);
  const receipt = await controller.sendMessage(paid);
  const entries = must(store.listEntries(actor, "ws-p"));
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ description: "午餐", approvalStatus: "posted", categoryKind: "expense", txDate: "2026-12-09" });
  expect(must(store.listEntryLines(actor, entries[0]!.id))).toEqual(expect.arrayContaining([
    expect.objectContaining({ accountId: "cash", direction: "credit", amountMinor: 1250, currency: "CNY" }),
    expect.objectContaining({ accountId: "daily-expense", direction: "debit", amountMinor: 1250, currency: "CNY" }),
  ]));
  expect(receipt).toMatchObject({ cards: [], postingReceipt: { entryId: entries[0]!.id, amountMinor: 1250, currency: "CNY" } });
  expect(must(store.listEntries(actor, "ws-c"))).toEqual([]);
});

it("treats money received into a verified personal account as income", async () => {
  const proposal: PostingProposal = { ...expense, direction: "income", directionSource: "确实收到了", amountMinor: 5075,
    amountSource: "50.75元", description: "咨询费" };
  const { controller, actor, store } = openPosting(proposal);
  await controller.sendMessage("2026-12-09第二卡确实收到了50.75元咨询费，把收入记下来");
  const entries = must(store.listEntries(actor, "ws-p"));
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ description: "咨询费", approvalStatus: "posted", categoryKind: "income" });
  expect(must(store.listEntryLines(actor, entries[0]!.id))).toEqual(expect.arrayContaining([
    expect.objectContaining({ accountId: "card2", direction: "debit", amountMinor: 5075, currency: "CNY" }),
    expect.objectContaining({ accountId: "daily-income", direction: "credit", amountMinor: 5075, currency: "CNY" }),
  ]));
});

it.each([
  ["amount", { amountMinor: 1251 }, paid],
  ["direction", { direction: "income" }, paid],
  ["account", { accountRef: "A2" }, paid],
  ["date", { date: "2026-12-08" }, paid],
  ["currency", { currency: "USD" }, paid],
  ["uncertainty", { commitment: "uncertain" }, paid],
  ["denial", {}, "2026-12-09用现金户实际付了12.50元买午餐，这笔别记"],
  ["hypothesis", {}, "假如2026-12-09用现金户实际付了12.50元买午餐，会怎么记"],
  ["multiple amounts", {}, "2026-12-09用现金户实际付了12.50元买午餐、18元买晚餐，分别记"],
] satisfies readonly [string, Partial<PostingProposal>, string][])("never writes on %s conflict", async (_, overrides, text) => {
  const { controller, actor, store } = openPosting({ ...expense, ...overrides });
  const reply = await controller.sendMessage(text);
  expect(reply).not.toHaveProperty("postingReceipt");
  expect(must(store.listEntries(actor, "ws-p"))).toEqual([]);
  expect(must(store.listEntries(actor, "ws-c"))).toEqual([]);
});

it("returns one persisted entry for concurrent sends and a recreated controller", async () => {
  const { controller, restartController, actor, store } = openPosting(expense);
  const [first, second] = await Promise.all([controller.sendMessage(paid), controller.sendMessage(paid)]);
  const recreated = await restartController().sendMessage(paid);
  const entries = must(store.listEntries(actor, "ws-p"));
  expect(entries).toHaveLength(1);
  for (const receipt of [first, second, recreated]) {
    expect(receipt).toMatchObject({ postingReceipt: { entryId: entries[0]!.id } });
  }
});

it("drops a delayed posting proposal after a switch away and back", async () => {
  let complete!: () => void;
  const release = new Promise<void>(resolve => { complete = resolve; });
  const { controller, actor, store } = openPosting(expense, "json", release);
  const delayed = controller.sendMessage(paid);
  // Let the request enter the gateway before exercising a change in the same book's revision.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  yes(controller.requestSwitch("ws-c"));
  yes(controller.confirmSwitch());
  yes(controller.requestSwitch("ws-p"));
  yes(controller.confirmSwitch());
  complete();
  expect(await delayed).not.toHaveProperty("postingReceipt");
  expect(must(store.listEntries(actor, "ws-p"))).toEqual([]);
  expect(must(store.listEntries(actor, "ws-c"))).toEqual([]);
});

it("holds rewritten duplicates and expires a stale approval if the matching original changes", async () => {
  const { controller, actor, store, restartController } = openPosting(expense);
  await controller.sendMessage(paid);
  const original = must(store.listEntries(actor, "ws-p"))[0]!;
  const variant = "午餐这笔是2026-12-09用现金户实际付了12.50元，也帮我记下来";
  const pending = await controller.sendMessage(variant);
  expect(pending).toMatchObject({ cards: [{ toolKind: "posting", simulation: "pending" }] });
  expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(1);
  mustPost(controller.voidEntry(original.id));
  if (!("cards" in pending)) throw new Error("expected duplicate card");
  expect(controller.resolveAssistantSimulation(pending.cards[0]!.id, "confirm")).toBe("expired");
  expect(await restartController().sendMessage(paid)).toMatchObject({
    postingReceipt: { entryId: original.id, status: "voided" },
  });
  expect(must(store.listEntries(actor, "ws-p")).map(entry => entry.entryKind).sort()).toEqual(["standard", "void"]);
  const retry = await controller.sendMessage(variant);
  expect(retry).toMatchObject({ cards: [{ toolKind: "posting", simulation: "pending" }] });
  expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(2);
  if (!("cards" in retry)) throw new Error("missing duplicate review");
  controller.resolveAssistantSimulation(retry.cards[0]!.id, "confirm");
  controller.resolveAssistantSimulation(retry.cards[0]!.id, "confirm");
  expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(3);
});

it("corrects a posted amount by reversing and replacing it, and never replays the old debit", async () => {
  const { controller, actor, store, restartController } = openPosting(expense);
  await controller.sendMessage(paid);
  const original = must(store.listEntries(actor, "ws-p"))[0]!;
  const input = { entryId: original.id, originalAmountMinor: 1250, description: original.description, categoryId: original.categoryId };
  const changed = controller.correctAssistantAmount({ ...input, amountText: "15.20" });
  expect(changed).toMatchObject({ posted: true, entryId: expect.any(String) });
  expect(controller.correctAssistantAmount({ ...input, amountText: "16.20" }).posted).toBe(false);
  const entries = must(store.listEntries(actor, "ws-p"));
  expect(entries).toHaveLength(3);
  expect(entries.find(entry => entry.id === original.id)?.approvalStatus).toBe("voided");
  const replacement = entries.find(entry => entry.id === changed.entryId);
  expect(replacement).toMatchObject({ parentEntryId: original.id, approvalStatus: "posted" });
  expect(must(store.listEntryLines(actor, replacement!.id))).toEqual(expect.arrayContaining([
    expect.objectContaining({ accountId: "cash", direction: "credit", amountMinor: 1520 }),
  ]));
  expect(await restartController().sendMessage(paid)).toMatchObject({ postingReceipt: { status: "voided", entryId: original.id } });
  const paraphrase = await controller.sendMessage("午餐这笔是2026-12-09用现金户实际付了12.50元，也帮我记下来");
  expect(paraphrase).toMatchObject({ cards: [{ toolKind: "posting", simulation: "pending" }] });
  expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(3);
});

it("keeps the original journal entry when the replacement operation fails after reversal", async () => {
  const { controller, actor, store } = openPosting(expense);
  await controller.sendMessage(paid);
  const original = must(store.listEntries(actor, "ws-p"))[0]!;
  const originalWriter = store.insertLine.bind(store);
  let writes = 0;
  const injected = vi.spyOn(store, "insertLine").mockImplementation(line => {
    if (++writes === 3) throw new Error("synthetic replacement failure");
    originalWriter(line);
  });
  try {
    expect(controller.correctAssistantAmount({ entryId: original.id, originalAmountMinor: 1250,
      description: original.description, categoryId: original.categoryId, amountText: "15.20" }).posted).toBe(false);
  } finally { injected.mockRestore(); }
  expect(writes).toBe(3);
  expect(must(store.listEntries(actor, "ws-p"))).toEqual([original]);
  expect(must(store.listEntryLines(actor, original.id))).toHaveLength(2);
});

it("uses today's local date for an undated completed transaction and respects spoken cents after zero", async () => {
  const proposal = { ...expense, date: undefined, dateSource: undefined, amountMinor: 10001, amountSource: "一百元零一分" };
  const { controller, store, actor } = openPosting(proposal);
  const result = await controller.sendMessage("麻烦把现金户实际付了一百元零一分的午餐记下来");
  expect(result).toMatchObject({ postingReceipt: { amountMinor: 10001, txDate: "2026-12-10", status: "posted" } });
  expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(1);
});

it("returns the existing journal result after an in-place description edit", async () => {
  const { controller, actor, store, restartController } = openPosting(expense);
  await controller.sendMessage(paid);
  const original = must(store.listEntries(actor, "ws-p"))[0]!;
  mustPost(controller.reviseEntry({ entryId: original.id, description: "已改午餐备注", categoryId: null }));
  const replayed = await restartController().sendMessage(paid);
  expect(replayed).toMatchObject({ postingReceipt: { entryId: original.id, replayed: true } });
  expect(must(store.listEntries(actor, "ws-p"))).toHaveLength(1);
  expect(controller.messages().some(turn => turn.financeRead?.facts.includes("已改午餐备注"))).toBe(true);
});

it("checks the offline posting fixtures against the local date and duplicate gate", async () => {
  const { controller, actor, store } = postingFixture(testGateway);
  const send = (text: string) => controller.sendMessage(text);
  const entries = () => must(store.listEntries(actor, "ws-p"));
  await send("今天用现金户实际付了12.50元合成午餐，帮我记账");
  expect(entries()).toHaveLength(1);
  await send("合成午餐今天用现金户实际付了12.50元，也帮我记账");
  expect(entries()).toHaveLength(1);
  await send("今天现金户实际收到50.75元合成咨询费，帮我记账");
  expect(entries()).toHaveLength(2);
});
