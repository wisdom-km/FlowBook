import type { Workspace } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";
import { confirmInvoice, notPosted, type InvoiceConfirmInput, type PostOutcome } from "./invoicePost";
import type { bindInvoiceSettlement } from "./invoiceSettlement";

interface CardConfirmation {
  readonly deps: AppControllerDeps;
  readonly current: () => Workspace | null;
  readonly workspaces: () => readonly Workspace[];
  readonly suggestions: ReadonlyMap<string, InvoiceConfirmInput>;
  readonly confirmedCards: Set<string>;
  readonly forgetCard: (workspaceId: string, cardId: string) => void;
  readonly remember: (entryId: string, description: string, categoryId: string | null) => void;
  readonly settlements: ReturnType<typeof bindInvoiceSettlement>;
}

export function bindCardConfirmation(host: CardConfirmation) {
  const { deps, current, workspaces, suggestions, confirmedCards, forgetCard, remember, settlements } = host;
  return function confirmCard(input: InvoiceConfirmInput): PostOutcome {
    const workspace = current();
    const id = deps.requestId();
    if (workspace === null) {
      return notPosted(id, "not_found", "还没有账本。");
    }
    const cardId = input.cardId;
    if (cardId !== undefined && cardId.length > 0 && confirmedCards.has(cardId)) {
      return notPosted(id, "already_confirmed", "这张确认卡已经入账，不能再记一次。");
    }
    const source = cardId ? suggestions.get(cardId) : undefined;
    if (source?.workspaceId && source.workspaceId !== workspace.id) {
      deps.logger.warn("scan_rejected", id, "mobile.receipt", { reason_code: "workspace_mismatch" });
      return notPosted(id, "workspace_mismatch", "草稿已转交或属于另一账本。");
    }
    const pending = cardId && deps.chat.getState().book(workspace.id).pendingCards.some(card => card.id === cardId);
    if ((cardId !== undefined && (!source || !pending)) || (!source && (input.currency || input.pdfSource || input.imageUri))) {
      return notPosted(id, "expired", "草稿已失效，请重新识别。");
    }
    const entryId = source?.paymentCurrency ? deps.entryId() : null;
    const posted = source?.paymentCurrency && entryId ? settlements.post(workspace, source, input, id, entryId) : confirmInvoice(
      { store: deps.store, actor: deps.actor, logger: deps.logger, requestId: id, nowIso: deps.now(), entryId: deps.entryId, noteEntry: remember },
      workspace,
      workspaces(),
      source?.currency ? { ...input, currency: source.currency, direction: source.direction } : input,
    );
    if (posted.posted && cardId !== undefined && cardId.length > 0) {
      if (entryId) remember(entryId, input.description, null);
      confirmedCards.add(cardId);
      forgetCard(workspace.id, cardId);
    }
    return posted;
  };
}
