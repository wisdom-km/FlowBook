import { ok } from "@flowbook/core";
import { correctAssistantPersonal, minorScale, type PersonalPeriodSelection, type Workspace } from "@flowbook/core";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { EntryFormInput, RatePreviewInput, StreamFilter } from "../ui/model/dailyModels";
import { commandOf } from "./controllerSupport";
import { calibrateAccount, readAccountDetail, toggleNetWorth } from "./accountOps";
import type { AppControllerDeps } from "./appControllerTypes";
import { refundEntry as postRefundEntry, restoreEntry, reviseEntry, voidPosted } from "./entryOps";
import { lockCurrentPeriod, readCompanyHub, readPersonalHub } from "./hubRead";
import { notPosted, postedOutcome, type PostOutcome } from "./invoicePost";
import { readEntryDetail, searchLedger, type AiSuggestion } from "./ledgerQuery";
import { readLendingBoard, repayLoan as postRepaymentEntry, settleSelected, writeOffLoan as postBadDebtEntry } from "./lendingOps";
import { parseMinor, postEntryForm as postForm, previewRate as previewForm } from "./manualEntry";

export function bindDaily(
  deps: AppControllerDeps,
  current: () => Workspace | null,
  workspaces: () => readonly Workspace[],
  hidden: () => boolean,
) {
  const suggestions = new Map<string, AiSuggestion>();
  function remember(entryId: string, description: string, categoryId: string | null): void {
    if (!suggestions.has(entryId)) {
      suggestions.set(entryId, { description, categoryId });
    }
  }
  function missing(): PostOutcome {
    return notPosted(deps.requestId(), "not_found", "还没有账本。");
  }
  function envFor(requestId: string) {
    return {
      store: deps.store,
      actor: deps.actor,
      logger: deps.logger,
      requestId,
      nowIso: deps.now(),
      entryId: deps.entryId,
      remember,
      workspaces: workspaces(),
    };
  }
  function flag(result: true | ScreenFailure, requestId: string, message: string): PostOutcome {
    if (result !== true) {
      return notPosted(result.requestId, "rejected", result.message);
    }
    return postedOutcome(requestId, message);
  }
  function book(): Workspace | null {
    return current();
  }
  return {
    remember,
    api: {
      searchLedger(query: string, filter: StreamFilter) {
        const workspace = book();
        const requestId = deps.requestId();
        if (workspace === null) {
          return { ok: false as const, requestId, message: "还没有账本。" };
        }
        return searchLedger(deps.store, deps.actor, workspace.id, workspace.baseCurrency, query, filter, requestId);
      },
      entryDetail(entryId: string) {
        const workspace = book();
        const requestId = deps.requestId();
        if (workspace === null) {
          return { ok: false as const, requestId, message: "还没有账本。" };
        }
        return readEntryDetail(deps.store, deps.actor, workspace.id, entryId, suggestions.get(entryId) ?? null, requestId);
      },
      reviseEntry(input: { entryId: string; description: string; categoryId: string | null }): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        const requestId = deps.requestId();
        return flag(reviseEntry(envFor(requestId), workspace.id, input.entryId, input.description, input.categoryId), requestId, "已保存修改");
      },
      correctAssistantAmount(input: { entryId: string; amountText: string; originalAmountMinor: number;
        description: string; categoryId: string | null }): PostOutcome & { entryId?: string } {
        const workspace = book();
        if (workspace === null) return missing();
        const requestId = deps.requestId();
        const amount = parseMinor(input.amountText, 2, false);
        if (!amount.ok) return notPosted(requestId, amount.error.reasonCode, amount.error.message);
        if (hidden()) return notPosted(requestId, "rejected", "请先关闭隐私模式再核对金额。");
        try {
          const result = correctAssistantPersonal(deps.store, commandOf(deps.actor, deps.logger, requestId, deps.now()), {
            workspaceId: workspace.id, originalId: input.entryId, originalAmountMinor: input.originalAmountMinor,
            originalDescription: input.description, originalCategoryId: input.categoryId,
            newAmountMinor: amount.value, newEntryId: deps.entryId(), voidEntryId: deps.entryId(),
          });
          return result.ok ? { ...postedOutcome(requestId, "已冲销原金额并完成更正"), entryId: result.value.id }
            : notPosted(requestId, result.error.reasonCode, result.error.message);
        } catch {
          return notPosted(requestId, "rejected", "更正未完成，请核对原记录。");
        }
      },
      restoreSuggestion(entryId: string): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        const requestId = deps.requestId();
        return flag(restoreEntry(envFor(requestId), workspace.id, entryId, suggestions.get(entryId) ?? null), requestId, "已恢复 AI 建议");
      },
      refundEntry(input: { entryId: string; amountText: string }): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        const requestId = deps.requestId();
        const detail = readEntryDetail(deps.store, deps.actor, workspace.id, input.entryId, null, requestId);
        if (!detail.ok) {
          return notPosted(requestId, "not_found", detail.message);
        }
        const amount = parseMinor(input.amountText, minorScale(detail.currency), false);
        if (!amount.ok) {
          return notPosted(requestId, amount.error.reasonCode, amount.error.message);
        }
        return flag(postRefundEntry(envFor(requestId), workspace.id, input.entryId, amount.value), requestId, "已记退款");
      },
      voidEntry(entryId: string): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        const requestId = deps.requestId();
        return flag(voidPosted(envFor(requestId), workspace.id, entryId), requestId, "已红字冲销");
      },
      personalHub(selection?: PersonalPeriodSelection) {
        const workspace = book();
        const requestId = deps.requestId();
        if (workspace === null) {
          return { ok: false as const, requestId, message: "还没有账本。" };
        }
        return readPersonalHub(envFor(requestId), workspace, selection);
      },
      companyHub() {
        const workspace = book();
        const requestId = deps.requestId();
        if (workspace === null) {
          return { ok: false as const, requestId, message: "还没有账本。" };
        }
        return readCompanyHub(envFor(requestId), workspace);
      },
      lockCurrentPeriod(): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        return lockCurrentPeriod(envFor(deps.requestId()), workspace);
      },
      previewRate(input: RatePreviewInput) {
        const workspace = book();
        const requestId = deps.requestId();
        if (workspace === null) {
          return { ok: false as const, requestId, message: "还没有账本。" };
        }
        return previewForm(envFor(requestId), workspace, input);
      },
      postEntryForm(input: EntryFormInput): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        return postForm(envFor(deps.requestId()), workspace, input);
      },
      archivePersonalAccount(accountId:string) {
        const workspace=book();
        if(!workspace || workspace.type!=="personal")return "请回到个人账本";
        const result=deps.store.runInTransaction(tx=>{
          const account=tx.getAccount(deps.actor,accountId);
          if(!account.ok)return account;
          const detail=readAccountDetail(envFor(deps.requestId()),workspace,accountId);
          if(!detail.ok || detail.balanceMinor!==0 || detail.subscriptions.length)
            return ok("请先核对并结清余额、解绑活跃订阅，再移除账户。");
          tx.updateAccount({...account.value,archivedAt:deps.now()});
          return ok("");
        });
        return result.ok ? result.value : "未移除，请重新检查账户。";
      },
      accountDetail(accountId: string) {
        const workspace = book();
        const requestId = deps.requestId();
        if (workspace === null) {
          return { ok: false as const, requestId, message: "还没有账本。" };
        }
        return readAccountDetail(envFor(requestId), workspace, accountId);
      },
      setAccountInNetWorth(accountId: string, include: boolean): PostOutcome {
        return toggleNetWorth(envFor(deps.requestId()), accountId, include);
      },
      calibrateAccount(input: { accountId: string; amountText: string }): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        return calibrateAccount(envFor(deps.requestId()), workspace, input.accountId, input.amountText);
      },
      lendingBoard() {
        const workspace = book();
        const requestId = deps.requestId();
        if (workspace === null) {
          return { ok: false as const, requestId, message: "还没有账本。" };
        }
        return readLendingBoard(envFor(requestId), workspace);
      },
      repayLoan(input: { entryId: string; amountText: string; cashAccountId: string }): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        const requestId = deps.requestId();
        const env = envFor(requestId);
        const board = readLendingBoard(env, workspace);
        if (!board.ok) {
          return notPosted(requestId, "not_found", board.message);
        }
        const row = board.loans.find((item) => item.entryId === input.entryId);
        if (row === undefined) {
          return notPosted(requestId, "not_found", "找不到这笔借贷。");
        }
        const amount = parseMinor(input.amountText, minorScale(row.currency), false);
        if (!amount.ok) {
          return notPosted(requestId, amount.error.reasonCode, amount.error.message);
        }
        return postRepaymentEntry(env, workspace, input.entryId, amount.value, input.cashAccountId);
      },
      writeOffLoan(input: { entryId: string; amountText: string }): PostOutcome {
        const workspace = book();
        if (workspace === null) {
          return missing();
        }
        const requestId = deps.requestId();
        const env = envFor(requestId);
        const board = readLendingBoard(env, workspace);
        if (!board.ok) {
          return notPosted(requestId, "not_found", board.message);
        }
        const row = board.loans.find((item) => item.entryId === input.entryId);
        if (row === undefined) {
          return notPosted(requestId, "not_found", "找不到这笔借贷。");
        }
        const amount = parseMinor(input.amountText, minorScale(row.currency), false);
        if (!amount.ok) {
          return notPosted(requestId, amount.error.reasonCode, amount.error.message);
        }
        return postBadDebtEntry(env, workspace, input.entryId, amount.value);
      },
      settleAdvances(input: { personalEntryIds: readonly string[] }): PostOutcome {
        if (book() === null) {
          return missing();
        }
        return settleSelected(envFor(deps.requestId()), input.personalEntryIds);
      },
    },
  };
}
