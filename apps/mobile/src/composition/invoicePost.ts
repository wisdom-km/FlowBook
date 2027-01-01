import {
  calculateAssets,
  postPersonalAdvance,
  postStandard,
  type ActorContext,
  type AppLogger,
  type Workspace,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { validDraftDate } from "./assistantDraftAccounts";
import { commandOf, totalsMatch } from "./controllerSupport";

export interface InvoiceConfirmInput {
  readonly direction?: "income" | "expense";
  readonly accountRequired?: boolean;
  readonly description: string;
  readonly txDate: string;
  readonly paymentAccountId: string;
  readonly categoryAccountId: string;
  readonly amountMinor: number;
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly grossMinor: number;
  readonly taxRateBps?: number;
  readonly linkPersonalAdvance: boolean;
  readonly cardId?: string;
  readonly imageUri?: string;
  readonly workspaceId?: string;
  readonly currency?: import("@flowbook/core").CurrencyCode;
  readonly paymentCurrency?: import("@flowbook/core").CurrencyCode;
  readonly settledAmountMinor?: number;
  readonly bookAmountMinor?: number;
  readonly useFxEstimate?: boolean;
  readonly pdfSource?: { readonly uri: string; readonly page: number; readonly total: number };
}

export interface ManualPostInput {
  readonly amountMinor: number;
  readonly description: string;
  readonly txDate: string;
}

export interface PostOutcome {
  readonly batchProgress?: { readonly succeeded: number; readonly failed: number; readonly notRun: number };
  readonly ok: boolean;
  readonly posted: boolean;
  readonly requestId: string;
  readonly reasonCode: string | null;
  readonly message: string;
  readonly netWorthMinor: number | null;
  readonly liquidMinor: number | null;
  readonly valuationMinor: number | null;
  readonly receivableMinor: number | null;
  readonly liabilityMinor: number | null;
}

interface PostDeps {
  readonly store: AppLedger;
  readonly actor: ActorContext;
  readonly logger: AppLogger;
  readonly requestId: string;
  readonly nowIso: string;
  readonly entryId: () => string;
  readonly noteEntry?: (entryId: string, description: string, categoryId: string | null) => void;
}

export function notPosted(requestId: string, reasonCode: string, message: string): PostOutcome {
  return {
    ok: false,
    posted: false,
    requestId,
    reasonCode,
    message,
    netWorthMinor: null,
    liquidMinor: null,
    valuationMinor: null,
    receivableMinor: null,
    liabilityMinor: null,
  };
}

export function postedOutcome(requestId: string, message: string): PostOutcome {
  return {
    ok: true,
    posted: true,
    requestId,
    reasonCode: null,
    message,
    netWorthMinor: null,
    liquidMinor: null,
    valuationMinor: null,
    receivableMinor: null,
    liabilityMinor: null,
  };
}

function layersOf(deps: PostDeps, workspaceId: string): PostOutcome {
  const assets = calculateAssets(deps.store, deps.actor, workspaceId);
  if (!assets.ok) {
    return notPosted(deps.requestId, assets.error.reasonCode, assets.error.message);
  }
  return {
    ok: true,
    posted: true,
    requestId: deps.requestId,
    reasonCode: null,
    message: "已入账",
    netWorthMinor: assets.value.netWorthMinor,
    liquidMinor: assets.value.liquidMinor,
    valuationMinor: assets.value.valuationMinor,
    receivableMinor: assets.value.receivableMinor,
    liabilityMinor: assets.value.liabilityMinor,
  };
}

function pick(store: AppLedger, actor: ActorContext, workspaceId: string, kind: "payment" | "category" | "receivable" | "payable", currency?: InvoiceConfirmInput["currency"]): string | null {
  const listed = store.listAccounts(actor, workspaceId);
  if (!listed.ok) {
    return null;
  }
  for (const account of listed.value) {
    if (account.archivedAt !== null || (currency && account.currency !== currency)) {
      continue;
    }
    if (kind === "payment" && account.groupKind === "liquid" && account.includeInNetWorth) {
      return account.id;
    }
    if (kind === "category" && !account.includeInNetWorth) {
      return account.id;
    }
    if (kind === "receivable" && account.groupKind === "receivable" && account.includeInNetWorth) {
      return account.id;
    }
    if (kind === "payable" && account.groupKind === "liability" && account.includeInNetWorth) {
      return account.id;
    }
  }
  return null;
}

export function postManual(deps: PostDeps, workspace: Workspace, input: ManualPostInput): PostOutcome {
  const payment = pick(deps.store, deps.actor, workspace.id, "payment");
  const category = pick(deps.store, deps.actor, workspace.id, "category");
  if (payment === null || category === null) {
    return notPosted(deps.requestId, "not_found", "还没有可记的收付账户。完整手动记账将在 Phase 4B 接入。");
  }
  const entryId = deps.entryId();
  const posted = postStandard(deps.store, commandOf(deps.actor, deps.logger, deps.requestId, deps.nowIso), {
    entryId,
    workspaceId: workspace.id,
    txDate: input.txDate,
    accrualPeriod: input.txDate.slice(0, 7),
    description: input.description,
    categoryKind: "expense",
    categoryId: null,
    paymentAccountId: payment,
    categoryAccountId: category,
    amountMinor: input.amountMinor,
  });
  if (!posted.ok) {
    return notPosted(deps.requestId, posted.error.reasonCode, posted.error.message);
  }
  deps.noteEntry?.(entryId, input.description, null);
  return layersOf(deps, workspace.id);
}

export function confirmInvoice(deps: PostDeps, workspace: Workspace, workspaces: readonly Workspace[], input: InvoiceConfirmInput): PostOutcome {
  if (input.workspaceId !== undefined && input.workspaceId !== workspace.id) {
    deps.logger.warn("scan_rejected", deps.requestId, "mobile.receipt", { reason_code: "workspace_mismatch" });
    return notPosted(deps.requestId, "workspace_mismatch", "这张草稿属于另一个账本，没有写入当前账本。");
  }
  if (input.currency !== undefined) {
    if (!validDraftDate(input.txDate)) return notPosted(deps.requestId, "invalid_date", "请核对交易日期。");
    const accounts = deps.store.listAccounts(deps.actor, workspace.id);
    if (!accounts.ok) return notPosted(deps.requestId, accounts.error.reasonCode, accounts.error.message);
    const active = accounts.value.filter((a) => a.archivedAt === null);
    const pay = active.find((a) => a.id === input.paymentAccountId && a.includeInNetWorth && a.groupKind === "liquid");
    const category = active.find((a) => a.id === input.categoryAccountId && !a.includeInNetWorth);
    if (input.direction === "income" && (category?.name !== "日常收入" || input.linkPersonalAdvance)) {
      return notPosted(deps.requestId, "income_account_required", "请核对收入科目，收入不能按垫付支出记账。");
    }
    const advance = input.linkPersonalAdvance && workspace.type === "company";
    if ((!advance && pay?.currency !== input.currency) || category?.currency !== input.currency ||
        workspace.baseCurrency !== input.currency) {
      deps.logger.warn("scan_rejected", deps.requestId, "mobile.receipt", { reason_code: "currency_or_account" });
      return notPosted(deps.requestId, "currency_or_account", "请核对原币、账本及账户。识票只支持同币种支付，跨币种请手动核对入账。");
    }
  }
  const matched = totalsMatch(input.netMinor, input.taxMinor, input.grossMinor, input.amountMinor);
  if (!matched.ok) {
    return notPosted(deps.requestId, matched.error.reasonCode, matched.error.message);
  }
  const ctx = commandOf(deps.actor, deps.logger, deps.requestId, deps.nowIso);
  if (input.linkPersonalAdvance && workspace.type === "company") {
    const personal = workspaces.find((item) => item.type === "personal" && item.archivedAt === null);
    const cash = personal === undefined ? null : pick(deps.store, deps.actor, personal.id, "payment", input.currency);
    const receivable = personal === undefined ? null : pick(deps.store, deps.actor, personal.id, "receivable", input.currency);
    const payable = pick(deps.store, deps.actor, workspace.id, "payable", input.currency);
    if (personal === undefined || (input.currency && personal.baseCurrency !== input.currency) || cash === null || receivable === null || payable === null) {
      return notPosted(deps.requestId, "not_found", "公私垫付的账户还不齐，这次没有入账。");
    }
    const personalEntryId = deps.entryId();
    const companyEntryId = deps.entryId();
    const linked = postPersonalAdvance(deps.store, ctx, {
      txDate: input.txDate,
      accrualPeriod: input.txDate.slice(0, 7),
      description: input.description,
      amountMinor: input.grossMinor,
      personal: { entryId: personalEntryId, workspaceId: personal.id, cashAccountId: cash, receivableAccountId: receivable },
      company: {
        entryId: companyEntryId,
        workspaceId: workspace.id,
        expenseAccountId: input.categoryAccountId,
        payableAccountId: payable,
      },
    });
    if (!linked.ok) {
      return notPosted(deps.requestId, linked.error.reasonCode, linked.error.message);
    }
    deps.noteEntry?.(personalEntryId, input.description, null);
    deps.noteEntry?.(companyEntryId, input.description, null);
    return layersOf(deps, workspace.id);
  }
  const entryId = deps.entryId();
  const posted = postStandard(deps.store, ctx, {
    entryId,
    workspaceId: workspace.id,
    txDate: input.txDate,
    accrualPeriod: input.txDate.slice(0, 7),
    description: input.description,
    categoryKind: input.direction ?? "expense",
    categoryId: null,
    paymentAccountId: input.paymentAccountId,
    categoryAccountId: input.categoryAccountId,
    amountMinor: input.amountMinor,
    netMinor: input.netMinor,
    taxMinor: input.taxMinor,
    grossMinor: input.grossMinor,
    taxRateBps: input.taxRateBps,
  });
  if (!posted.ok) {
    return notPosted(deps.requestId, posted.error.reasonCode, posted.error.message);
  }
  deps.noteEntry?.(entryId, input.description, null);
  return layersOf(deps, workspace.id);
}
