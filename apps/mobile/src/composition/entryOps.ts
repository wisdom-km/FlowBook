import {
  REASON,
  domainError,
  err,
  ok,
  postRefund,
  voidEntry,
  type ActorContext,
  type AppLogger,
  type DomainError,
  type JournalEntry,
  type Result,
} from "@flowbook/core";
import type { AppLedger } from "./appLedger";
import { commandOf } from "./controllerSupport";
import type { AiSuggestion } from "./ledgerQuery";
import type { ScreenFailure } from "../ui/model/core5Models";

interface WriteEnv {
  readonly store: AppLedger;
  readonly actor: ActorContext;
  readonly logger: AppLogger;
  readonly requestId: string;
  readonly nowIso: string;
  readonly entryId: () => string;
}

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function reject(env: WriteEnv, reasonCode: string, message: string): ScreenFailure {
  env.logger.error("entry_rejected", env.requestId, "mobile.ledger", { reason_code: reasonCode, entry_kind: "standard" });
  return fail(env.requestId, message);
}

function load(env: WriteEnv, workspaceId: string, entryId: string): Result<JournalEntry, DomainError> {
  const entries = env.store.listEntries(env.actor, workspaceId);
  if (!entries.ok) {
    return entries;
  }
  const entry = entries.value.find((item) => item.id === entryId);
  if (entry === undefined) {
    return err(domainError(REASON.notFound, "找不到这笔记账。"));
  }
  return ok(entry);
}

function blocked(env: WriteEnv, entry: JournalEntry): ScreenFailure | null {
  if (entry.approvalStatus === "voided" || entry.entryKind === "void") {
    return reject(env, "already_voided", "这笔记账已经冲销，不能再改。");
  }
  if (entry.lockedAt !== null) {
    return reject(env, "period_locked", "已封账分录禁止修改。");
  }
  const period = env.store.isPeriodLocked(env.actor, entry.workspaceId, entry.accrualPeriod);
  if (!period.ok) {
    return fail(env.requestId, period.error.message);
  }
  if (period.value) {
    return reject(env, "period_locked", "这个月份已经封账，不能再改。");
  }
  return null;
}

export function reviseEntry(
  env: WriteEnv,
  workspaceId: string,
  entryId: string,
  description: string,
  categoryId: string | null,
): true | ScreenFailure {
  const loaded = load(env, workspaceId, entryId);
  if (!loaded.ok) {
    return fail(env.requestId, loaded.error.message);
  }
  const stop = blocked(env, loaded.value);
  if (stop) {
    return stop;
  }
  if (categoryId !== null) {
    const categories = env.store.listCategories(env.actor, workspaceId);
    if (!categories.ok) {
      return fail(env.requestId, categories.error.message);
    }
    if (!categories.value.some((item) => item.id === categoryId)) {
      return reject(env, "not_found", "这个分类不在当前账本。");
    }
  }
  const next = { ...loaded.value, description: description.trim(), categoryId };
  const saved = env.store.runInTransaction((tx) => {
    tx.updateEntry(next);
    return ok(next);
  });
  if (!saved.ok) {
    return fail(env.requestId, saved.error.message);
  }
  env.logger.info("entry_saved", env.requestId, "mobile.ledger", { entry_kind: next.entryKind });
  return true;
}

export function restoreEntry(
  env: WriteEnv,
  workspaceId: string,
  entryId: string,
  suggestion: AiSuggestion | null,
): true | ScreenFailure {
  if (suggestion === null) {
    return reject(env, "not_found", "这笔记账没有可恢复的 AI 建议。");
  }
  return reviseEntry(env, workspaceId, entryId, suggestion.description, suggestion.categoryId);
}

export function refundEntry(env: WriteEnv, workspaceId: string, entryId: string, amountMinor: number): true | ScreenFailure {
  const loaded = load(env, workspaceId, entryId);
  if (!loaded.ok) {
    return fail(env.requestId, loaded.error.message);
  }
  if (loaded.value.entryKind !== "standard" || loaded.value.categoryKind !== "expense") {
    return reject(env, "rejected", "只有支出标准单可以退款。");
  }
  const lines = env.store.listEntryLines(env.actor, entryId);
  if (!lines.ok) {
    return fail(env.requestId, lines.error.message);
  }
  const cash = lines.value.find((line) => line.direction === "credit");
  const category = lines.value.find((line) => line.direction === "debit");
  if (cash === undefined || category === undefined) {
    return reject(env, "not_found", "原支出缺少收付两边，不能退款。");
  }
  const posted = postRefund(env.store, commandOf(env.actor, env.logger, env.requestId, env.nowIso), {
    entryId: env.entryId(),
    workspaceId,
    txDate: loaded.value.txDate,
    accrualPeriod: loaded.value.accrualPeriod,
    description: loaded.value.description,
    cashAccountId: cash.accountId,
    principalAccountId: category.accountId,
    amountMinor,
    originalEntryId: entryId,
  });
  if (!posted.ok) {
    return fail(env.requestId, posted.error.message);
  }
  return true;
}

export function voidPosted(env: WriteEnv, workspaceId: string, entryId: string): true | ScreenFailure {
  const posted = voidEntry(env.store, commandOf(env.actor, env.logger, env.requestId, env.nowIso), {
    workspaceId,
    entryId,
    voidEntryId: env.entryId(),
  });
  if (!posted.ok) {
    return fail(env.requestId, posted.error.message);
  }
  return true;
}
