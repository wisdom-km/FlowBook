import type { Workspace } from "@flowbook/core";
import type { InvoiceConfirmInput, PostOutcome } from "./invoicePost";
import type { AppControllerDeps } from "./appControllerTypes";
import type { ChatSelection } from "./chatHistory";
import { bindUtility } from "./utilityBind";

export function wireUtility(input: {
  readonly deps: AppControllerDeps;
  current(): Workspace | null;
  workspaces(): readonly Workspace[];
  onReopen(): void;
  setCurrent(id: string): void;
  readonly suggestions: Map<string, InvoiceConfirmInput>;
  readonly confirmed: Set<string>;
  forgetCard(workspaceId: string, cardId: string): void;
  confirmCard(input: InvoiceConfirmInput): PostOutcome;
  setPrivacy(value: boolean): void;
  replaceThread(workspaceId: string, turns: readonly { readonly role: string; readonly text: string; readonly thinking?: string; readonly thoughtSeconds?: number }[]): void;
  readonly chats: ChatSelection;
}) {
  let database = input.deps.device?.db ?? null;
  const api = bindUtility({
    deps: input.deps,
    current: input.current,
    workspaces: input.workspaces,
    setCurrent: input.setCurrent,
    suggestions: input.suggestions,
    confirmed: input.confirmed,
    forgetCard: input.forgetCard,
    confirmCard: input.confirmCard,
    database: () => database,
    setDatabase: (db) => {
      database = db;
      input.onReopen();
    },
    adoptStore: (store) => {
      Object.assign(input.deps, { store });
    },
    adoptGateway: (gateway) => {
      Object.assign(input.deps, { gateway });
    },
    setPrivacy: input.setPrivacy,
    replaceThread: input.replaceThread,
  }, input.chats);
  return { api, database: () => database };
}
