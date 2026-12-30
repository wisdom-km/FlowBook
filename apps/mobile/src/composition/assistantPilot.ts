import { createAssistantToolExecution, type AssistantToolCall, type Workspace } from "@flowbook/core";
import { readToolStream } from "../adapters/ai/assistantToolStream";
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

  async function handle(workspace: Workspace, text: string, sentAt: string, initialScope: string) {
    if (deps.assistantToolPilot === false || workspace.type !== "personal") return null;
    const command = text.normalize("NFKC").trim();
    const [first = "", ...tail] = command.split(/[,，;；。\r\n]/);
    const clause = first.trim();
    const politeness = /^(?:(?:请|能|可以|能否|可否|麻烦)\s*)?(?:帮我\s*)?/;
    const action = clause.replace(politeness, "");
    const inquiry = /^(看看|看一下|查询|查一下|核对|检查)\s*(.*(?:账户|账号|卡)(?:吗)?\??)$/.exec(action);
    const rehearsal = /^(?:演练|模拟记账)\s*(?:一笔\s*)?[0-9]+(?:\.[0-9]{1,2})?\s*元(?:的记账)?$/.test(action);
    const simulation = /^模拟记账\s*([0-9]+)(?:\.([0-9]{1,2}))?\s*元$/.exec(command);
    const exactAccount = /^查询账户\s+([^\r\n]{1,80})$/.exec(clause)?.[1]?.trim();
    const gateway = deps.gateway;
    const routed = !simulation && !exactAccount && gateway?.proposeAssistantTool && (inquiry || rehearsal);
    if ((simulation || exactAccount || routed || /(?:账户|演练|模拟记账)/.test(command)) &&
        /(?:不要|不必|别|不用|无需)\s*(?:帮我\s*)?(?:查询|查|看|核对|检查|模拟|演练)/.test(command)) {
      return { text: "已跳过本次工具操作。" };
    }
    if (!simulation && !exactAccount && !routed) return null;
    // Extra clauses may change the action. Only allow a trailing self-description
    // or courtesy phrase, and never add either to the tool request.
    if (tail.some(part => /(?:算了|取消|撤回|不查|不用|再说|等等)/.test(part) ||
        !/^(?:$|谢谢[!！]?|我的[^问?？]{1,20}是[^问?？]+)$/.test(part.trim()))) {
      return { text: "已跳过本次工具操作。" };
    }

    const requestId = deps.requestId();
    const route = simulation || rehearsal ? "simulation" : "account";
    const amounts = route === "simulation"
      ? [...clause.matchAll(/(?:^|[^\d.-])([0-9]+)(?:\.([0-9]{1,2}))?\s*元/g)] : [];
    const amount = amounts.length === 1 ? Number(amounts[0]![1] + (amounts[0]![2] ?? "").padEnd(2, "0")) : null;
    const started = Date.now();
    function done(reason: string) {
      deps.logger.info("assistant_tool_pilot", requestId, "mobile.assistant", {
        route, reason_code: reason, duration_ms: Date.now() - started,
      });
    }
    const active = () => scope() === initialScope && deps.actor.authorizedWorkspaceIds.includes(workspace.id);
    if (!active()) {
      done("scope");
      return { text: "账本或会话已切换，请重新发起操作。" };
    }
    if ((routed || exactAccount) && hidden()) {
      done("hidden");
      return { text: "隐私模式已开启，请到账户页面查看。" };
    }
    if (route === "simulation" && (amount === null || !Number.isSafeInteger(amount) || amount <= 0)) {
      done("invalid");
      return { text: "请提供唯一且有效的模拟金额。" };
    }

    const list = () => {
      const result = deps.store.listAccounts(deps.actor, workspace.id);
      return result.ok ? result.value.filter(item => item.archivedAt === null) : [];
    };
    const requestedAccount = inquiry?.[2]?.trim().replace(/^(?:我的|账户\s*)/, "");
    const accounts = route === "account" ? list().filter(item => {
      if (exactAccount) return item.name === exactAccount;
      return requestedAccount?.startsWith(item.name) &&
        /^\s*(?:这个|这张|的)?(?:账户|账号|卡)?(?:吗)?\??$/.test(requestedAccount.slice(item.name.length));
    }) : [];
    if (route === "account" && accounts.length !== 1) {
      done("account");
      return { text: "当前账本没有唯一匹配的账户，请核对账户名称。" };
    }
    const references = new Map(accounts.map((item, index) => [`A${index + 1}`, item.id]));
    const context = {
      workspaceId: workspace.id, sessionId: initialScope, revision: 0, personal: true, sentAt,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const runner = createAssistantToolExecution(context, () => active() ? context : { ...context, personal: false },
      (_, reference) => list().find(item => item.id === references.get(reference)) ?? null);
    let call: AssistantToolCall | null;
    if (simulation) {
      call = amount === null ? null : { name: "ledger.simulate", arguments: { amountMinor: amount } };
    } else if (exactAccount) {
      call = { name: "account.lookup", arguments: { reference: "A1" } };
    } else {
      const safeText = accounts[0] ? (inquiry?.[1] === "看看" ? "看看账户 A1" : "查询账户 A1")
        : `模拟记账金额最小单位 ${amount}。${command.includes("演练") ? "演练" : "模拟"}`;
      try {
        call = gateway?.proposeAssistantTool
          ? await readToolStream(gateway.proposeAssistantTool({ requestId, text: safeText })) : null;
      } catch {
        call = null;
      }
      if (!active() || hidden()) {
        done("scope");
        return { text: "当前状态已变化，请重新发起操作。" };
      }
    }
    if (!call || (route === "account") !== (call.name === "account.lookup") ||
        (call.name === "ledger.simulate" && call.arguments.amountMinor !== amount)) {
      done("invalid");
      return { text: "这次没有得到有效的工具提案，请核对操作后重试。" };
    }
    const id = deps.entryId();
    const receipt = runner.execute(id, call);
    done(receipt.status === "refused" ? receipt.reason : receipt.status);
    if (receipt.status === "read") {
      return { text: `${receipt.account.name} · ${receipt.account.currency} · 当前个人账本` };
    }
    if (receipt.status !== "preview") return { text: "请核对账户或模拟金额。" };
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
