import { parseToolCall } from "./toolDirectory";

export interface AssistantToolScope {
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly personal: boolean;
  readonly revision: number;
  readonly timeZone: string;
  readonly sentAt: string;
}

export interface AssistantAccountSummary {
  readonly name: string;
  readonly currency: string;
}

export type AssistantToolReceipt =
  | { readonly status: "read"; readonly account: AssistantAccountSummary }
  | { readonly status: "preview"; readonly amountMinor: number }
  | { readonly status: "refused"; readonly reason: "invalid" | "scope" | "account" | "conflict" };

export function createAssistantToolExecution(
  scope: AssistantToolScope,
  currentScope: () => AssistantToolScope,
  lookup: (scope: AssistantToolScope, reference: string) => AssistantAccountSummary | null,
) {
  const receipts = new Map<string, { call: string; receipt: AssistantToolReceipt }>();
  function execute(operationId: string, proposal: unknown): AssistantToolReceipt {
    const current = currentScope();
    if (!scope.personal || !current.personal || scope.workspaceId !== current.workspaceId ||
        scope.sessionId !== current.sessionId || scope.revision !== current.revision) {
      return { status: "refused", reason: "scope" };
    }
    const call = parseToolCall(proposal);
    if (!operationId || !call) return { status: "refused", reason: "invalid" };
    const encoded = JSON.stringify(call);
    const cached = receipts.get(operationId);
    if (cached) return cached.call === encoded ? cached.receipt : { status: "refused", reason: "conflict" };
    let receipt: AssistantToolReceipt;
    if (call.name === "ledger.simulate") {
      receipt = { status: "preview", amountMinor: call.arguments.amountMinor };
    } else {
      const account = lookup(scope, call.arguments.reference);
      receipt = account ? { status: "read", account: { name: account.name, currency: account.currency } }
        : { status: "refused", reason: "account" };
    }
    receipts.set(operationId, { call: encoded, receipt });
    return receipt;
  }
  return { execute };
}
