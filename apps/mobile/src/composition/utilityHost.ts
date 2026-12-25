import type { AiGatewayPort, Workspace } from "@flowbook/core";
import type { SqlExecutor } from "../adapters/sqlite/sqlDriver";
import type { InvoiceConfirmInput, PostOutcome } from "./invoicePost";
import type { AppControllerDeps } from "./appControllerTypes";
import type { AppLedger } from "./appLedger";

export interface UtilityHost {
  readonly deps: AppControllerDeps;
  current(): Workspace | null;
  workspaces(): readonly Workspace[];
  setCurrent(id: string): void;
  readonly suggestions: Map<string, InvoiceConfirmInput>;
  readonly confirmed: Set<string>;
  forgetCard(workspaceId: string, cardId: string): void;
  confirmCard(input: InvoiceConfirmInput): PostOutcome;
  database(): SqlExecutor | null;
  setDatabase(db: SqlExecutor): void;
  adoptStore(store: AppLedger): void;
  adoptGateway(gateway: AiGatewayPort | null): void;
  setPrivacy(value: boolean): void;
  replaceThread(workspaceId: string, turns: readonly { readonly role: string; readonly text: string; readonly thinking?: string; readonly thoughtSeconds?: number }[]): void;
}
