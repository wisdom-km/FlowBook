import { createAssistantToolExecution, type Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import type { StoredCard } from "./chatThread";

type Simulation = NonNullable<StoredCard["simulation"]>;
interface ScopedSimulation {
  readonly scope: string;
  readonly requestId: string;
  readonly state: Simulation;
}

export function bindAssistantPilot(deps: AppControllerDeps, scope: () => string, hidden: () => boolean) {
  const cards = new Map<string, ScopedSimulation>();

  function handle(workspace: Workspace, text: string, sentAt: string, initialScope: string) {
    if (deps.assistantToolPilot === false || workspace.type !== "personal") return null;
    const command = text.normalize("NFKC").trim();
    const simulation = /^模拟记账\s*([0-9]+)(?:\.([0-9]{1,2}))?\s*元$/.exec(command);
    const account = /^查询账户\s+([^\r\n]{1,80})$/.exec(command)?.[1]?.trim();
    if (!simulation && !account) return null;
    const requestId = deps.requestId();
    function done(route: "account" | "simulation", reason: string, started: number) {
      deps.logger.info("assistant_tool_pilot", requestId, "mobile.assistant", {
        route, reason_code: reason, duration_ms: Date.now() - started,
      });
    }
    const started = Date.now();
    if (scope() !== initialScope || !deps.actor.authorizedWorkspaceIds.includes(workspace.id)) {
      done(account ? "account" : "simulation", "scope", started);
      return { text: "账本或会话已切换，请重新发起操作。" };
    }
    const context = {
      workspaceId: workspace.id, sessionId: initialScope, revision: 0, personal: true, sentAt,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const runner = createAssistantToolExecution(context, () => scope() === initialScope ? context : { ...context, personal: false }, () => {
      const result = deps.store.listAccounts(deps.actor, workspace.id);
      if (!result.ok) return null;
      const matches = result.value.filter(item => item.archivedAt === null && item.name === account);
      return matches.length === 1 ? matches[0]! : null;
    });
    const id = deps.entryId();
    if (account) {
      if (hidden()) {
        done("account", "hidden", started);
        return { text: "隐私模式下请到账户页面查看。" };
      }
      const receipt = runner.execute(id, { name: "account.lookup", arguments: { reference: "A1" } });
      done("account", receipt.status, started);
      return { text: receipt.status === "read" ? `${receipt.account.name} · ${receipt.account.currency} · 当前个人账本`
        : "当前账本没有唯一匹配的账户，请核对账户名称。" };
    }
    if (!simulation) return null;
    const amountMinor = Number(simulation[1] + (simulation[2] ?? "").padEnd(2, "0"));
    const receipt = runner.execute(id, { name: "ledger.simulate", arguments: { amountMinor } });
    done("simulation", receipt.status, started);
    if (receipt.status !== "preview") return { text: "请输入有效的模拟金额。" };
    const state: Simulation = { status: "pending" };
    cards.set(id, { scope: initialScope, requestId, state });
    return { text: "这是模拟操作，确认后会显示演练结果。", card: {
      id, title: "模拟记账", amountMinor: receipt.amountMinor, currency: "CNY", workspaceType: "personal", simulation: state,
    } satisfies StoredCard };
  }

  function resolve(id: string, decision: "confirm" | "cancel"): Simulation["status"] {
    const card = cards.get(id);
    if (!card) return "expired";
    if (card.state.status !== "pending") return card.state.status;
    card.state.status = card.scope !== scope() ? "expired" : decision === "confirm" ? "confirmed" : "cancelled";
    deps.logger.info("assistant_tool_pilot", card.requestId, "mobile.assistant", {
      route: "simulation", reason_code: card.state.status,
    });
    return card.state.status;
  }

  return { handle, resolve };
}
