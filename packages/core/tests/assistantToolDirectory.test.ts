import { expect, it } from "vitest";
import { parseToolCall, readAssistantToolReply } from "../src/application/assistant/toolDirectory";

it("validates the same allowlisted actions for native and structured replies", () => {
  const action = { name: "account.lookup", arguments: { reference: "A1" } };
  expect(parseToolCall(action)).toEqual(action);
  expect(parseToolCall({ name: "account.lookup", arguments: '{"reference":"A1"}' })).toEqual(action);
});

it("accepts complete responses only and routes both transports to the same action", () => {
  const native = { name: "ledger.simulate", arguments: '{"amountMinor":1000}' };
  const text = '{"name":"ledger.simulate","arguments":{"amountMinor":1000}}';
  const expected = { name: "ledger.simulate", arguments: { amountMinor: 1000 } };
  expect(readAssistantToolReply({ transport: "native", finished: true, calls: [native] })).toEqual(expected);
  expect(readAssistantToolReply({ transport: "json", finished: true, text })).toEqual(expected);
  expect(readAssistantToolReply({ transport: "native", finished: true, calls: [native, native] })).toBeNull();
  expect(readAssistantToolReply({ transport: "native", finished: false, calls: [native] })).toBeNull();
  expect(readAssistantToolReply({ transport: "json", finished: false, text })).toBeNull();
  expect(readAssistantToolReply({ transport: "json", finished: true, text: text.slice(0, -1) })).toBeNull();
});

it.each([
  { name: "account.lookup", arguments: '{"reference":"A1"' },
  { name: "account.lookup", arguments: { reference: "A1", workspaceId: "other" } },
  { name: "account.lookup", arguments: { reference: "A1" }, token: "hidden" },
  { name: "account.lookup", arguments: { reference: "../other" } },
  { name: "ledger.post", arguments: {} },
  { name: "account.lookup", arguments: '{"reference":"A1","reference":"A2"}' },
])("rejects an unregistered or malformed proposal", proposal => {
  expect(parseToolCall(proposal)).toBeNull();
});
