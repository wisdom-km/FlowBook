import { expect, it, vi } from "vitest";
import { createAssistantToolExecution } from "../src/application/assistant/toolExecution";

it("scopes reads to their original book and session and returns one receipt per operation", () => {
  const scope = { workspaceId: "personal", sessionId: "chat", personal: true, revision: 1, timeZone: "Asia/Shanghai", sentAt: "2026-12-31T23:59:45+08:00" };
  let current = scope;
  const lookup = vi.fn(() => ({name: "合成账户", currency: "CNY", privateData: "excluded"}));
  const tools = createAssistantToolExecution(scope, () => current, lookup);
  const read = {name: "account.lookup", arguments: {reference: "A1"}};
  expect(tools.execute("request", read)).toEqual({status: "read", account: {name: "合成账户", currency: "CNY"}});
  expect(tools.execute("request", {...read, arguments: '{"reference":"A1"}'})).toEqual(tools.execute("request", read));
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(tools.execute("request", {...read, arguments: { reference: "A2" }})).toEqual({status: "refused", reason: "conflict"});
  expect(tools.execute("preview", {name: "ledger.simulate", arguments: {amountMinor: 3200}})).toEqual({status: "preview", amountMinor: 3200});
  current = {...scope, workspaceId: "company", personal: false, revision: 2};
  expect(tools.execute("request", read)).toEqual({status: "refused", reason: "scope"});
  current = {...scope, revision: 3};
  expect(tools.execute("request", read)).toEqual({status: "refused", reason: "scope"});
  expect(lookup).toHaveBeenCalledTimes(1);
});
