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
  '{"amountMinor":1,"amountMinor":999}',
  '{"amountMinor":1,"amount\\u004dinor":999}',
  '{"amountMinor":1.00000000000000001}',
  '{"amountMinor":1e2}',
  '{"amountMinor":9007199254740992}',
  '{"amountMinor":"100"}',
  '{"amountMinor":{"value":100}}',
  '{"amountMinor":100,"extra":null}',
  '{"amountMinor":100,}',
])("rejects the same invalid wire arguments over both transports: %s", args => {
  const name = "ledger.simulate";
  expect(readAssistantToolReply({ transport: "native", finished: true, calls: [{ name, arguments: args }] })).toBeNull();
  expect(readAssistantToolReply({ transport: "json", finished: true, text: '{"name":"ledger.simulate","arguments":' + args + '}' })).toBeNull();
});

it.each([
  '{"name":"unknown","name":"ledger.simulate","arguments":{"amountMinor":100}}',
  '{"n\\u0061me":"unknown","name":"ledger.simulate","arguments":{"amountMinor":100}}',
  '{"name":"ledger.simulate","arguments":{},"arg\\u0075ments":{"amountMinor":100}}',
  '{"name":"ledger.simulate","arguments":"{\\"amountMinor\\":100}"}',
  '{"name":"ledger.simulate","arguments":{"amountMinor":100}} trailing',
  'null',
])("rejects malformed or duplicate structured envelopes: %s", text => {
  expect(readAssistantToolReply({ transport: "json", finished: true, text })).toBeNull();
});

it("accepts reordered envelope fields and equivalent escaped names in both transports", () => {
  const args = '{"ref\\u0065rence":"\\u00411"}';
  const expected = { name: "account.lookup", arguments: { reference: "A1" } };
  expect(readAssistantToolReply({ transport: "native", finished: true,
    calls: [{ name: "account.lookup", arguments: args }] })).toEqual(expected);
  expect(readAssistantToolReply({ transport: "json", finished: true,
    text: ' \r\n{"arg\\u0075ments":' + args + ', "n\\u0061me":"account.lookup"}\t' })).toEqual(expected);
});

it("rejects native inputs that have lost their raw argument tokens and malformed envelopes", () => {
  expect(readAssistantToolReply({ transport: "native", finished: true,
    calls: [{ name: "ledger.simulate", arguments: { amountMinor: 100 } }] })).toBeNull();
  expect(readAssistantToolReply({ transport: "native", finished: true, calls: [null] })).toBeNull();
  expect(readAssistantToolReply({ transport: "native", finished: true, calls: [Object.create({ name: "account.lookup", arguments: '{"reference":"A1"}' })] })).toBeNull();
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
