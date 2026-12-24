import type { ActorContext, AiGatewayPort, AppLogger, FxRatePort } from "@flowbook/core";
import type { AppLedger, ChatPort } from "./appLedger";

export interface AppControllerDeps {
  readonly store: AppLedger;
  readonly logger: AppLogger;
  readonly gateway: AiGatewayPort | null;
  readonly fx: FxRatePort | null;
  readonly chat: ChatPort;
  readonly actor: ActorContext;
  readonly now: () => string;
  readonly requestId: () => string;
  readonly entryId: () => string;
}
