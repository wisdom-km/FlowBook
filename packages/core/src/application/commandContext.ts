import type { AppLogger } from "../logging/logger";
import type { ActorContext } from "../domain/ledgerTypes";

export interface CommandContext {
  readonly actor: ActorContext;
  readonly requestId: string;
  readonly logger: AppLogger;
  readonly nowIso: string;
}

export const LEDGER_MODULE = "core.ledger";
