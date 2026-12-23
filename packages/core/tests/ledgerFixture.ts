import type { CommandContext } from "../src/application/commandContext";
import type { Account, ActorContext, ActorRole, Workspace } from "../src/domain/ledgerTypes";
import type { CurrencyCode } from "../src/domain/money";
import type { DomainError, Result } from "../src/domain/result";
import { LogLine, type AppLogger, type LogFields } from "../src/logging/logger";
import { MemoryLedgerStore } from "./memoryLedgerStore";

export const NOW = "2026-12-23T00:00:00.000Z";
export const DAY = "2026-12-23";
export const PERIOD = "2026-12";

export function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) {
    throw new Error(`${result.error.reasonCode}`);
  }
  return result.value;
}

export function code<T>(result: Result<T, DomainError>): string {
  return result.ok ? "ok" : result.error.reasonCode;
}

export function capture(actor: ActorContext, requestId = "req-1"): { ctx: CommandContext; lines: string[] } {
  const lines: string[] = [];
  const write =
    (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, id: string, module: string, fields?: LogFields): void => {
      lines.push(LogLine.format({ timestamp: NOW, level, event, requestId: id, module, fields }));
    };
  const logger: AppLogger = { info: write("INFO"), warn: write("WARN"), error: write("ERROR") };
  return { lines, ctx: { actor, requestId, logger, nowIso: NOW } };
}

export function actor(role: ActorRole, workspaceIds: readonly string[]): ActorContext {
  return { userId: "user-1", role, authorizedWorkspaceIds: workspaceIds };
}

export function workspace(id: string, type: Workspace["type"], baseCurrency: CurrencyCode): Workspace {
  return { id, type, name: id, baseCurrency, archivedAt: null };
}

export function account(fields: {
  readonly id: string;
  readonly workspaceId: string;
  readonly groupKind: Account["groupKind"];
  readonly currency: CurrencyCode;
  readonly includeInNetWorth?: boolean;
  readonly openingBalanceMinor?: number;
  readonly openingRateE6?: number;
  readonly archivedAt?: string | null;
}): Account {
  return {
    name: fields.id,
    includeInNetWorth: true,
    openingBalanceMinor: 0,
    openingRateE6: fields.currency === "CNY" ? 1_000_000 : 7_200_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    ...fields,
  };
}

export function personalBook(openingBalanceMinor = 200_000): {
  store: MemoryLedgerStore;
  ws: Workspace;
  ctx: CommandContext;
  lines: string[];
} {
  const ws = workspace("ws-p", "personal", "CNY");
  const who = actor("owner", [ws.id]);
  const store = new MemoryLedgerStore();
  store.seed({
    workspaces: [ws],
    accounts: [
      account({ id: "cash", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor }),
      account({ id: "spend", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
      account({ id: "income", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
      account({ id: "recv", workspaceId: ws.id, groupKind: "receivable", currency: "CNY" }),
      account({ id: "loan", workspaceId: ws.id, groupKind: "liability", currency: "CNY" }),
      account({ id: "sink", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
      account({ id: "bad", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
    ],
  });
  return { store, ws, ...capture(who) };
}
