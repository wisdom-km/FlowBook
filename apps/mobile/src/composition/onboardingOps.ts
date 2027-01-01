import {
  REASON,
  crossRateE6,
  domainError,
  err,
  CREDIT_PRESETS, findAssetPreset,
  findBankPreset,
  minorScale,
  ok,
  searchBankPresets,
  searchValuationPresets,
  SUPPORTED_CURRENCIES,
  type ActorContext,
  type BankRegion,
  type CurrencyCode,
  type DomainError,
  type GroupKind,
  type Result,
  type WorkspaceType,
} from "@flowbook/core";
import type { ScreenFailure } from "../ui/model/core5Models";
import type { BankChoice, ColdStartInput, ColdStartValue, PickerInput, PickerValue } from "../ui/model/utilityModels";
import type { AppLedger } from "./appLedger";
import { parseMinor } from "./manualEntry";
import type { UtilityHost } from "./utilityHost";

const GROUPS: readonly GroupKind[] = ["liquid", "valuation", "receivable", "liability"];
const INTERNAL = [
  { name: "校准调整", kind: "liquid" },
  { name: "日常支出", kind: "liquid" },
  { name: "日常收入", kind: "liquid" },
] as const;

function fail(requestId: string, message: string): ScreenFailure {
  return { ok: false, requestId, message };
}

function currencyOf(value: string): CurrencyCode | null {
  return SUPPORTED_CURRENCIES.find((item) => item === value) ?? null;
}

export function grantWorkspace(actor: ActorContext, id: string, type: WorkspaceType): Result<true, DomainError> {
  if (actor.role === "accountant" && type === "personal") {
    return err(domainError(REASON.accountantPersonalForbidden, "会计角色严禁读取个人账本。"));
  }
  const ids = actor.authorizedWorkspaceIds as string[];
  if (!ids.includes(id)) {
    ids.push(id);
  }
  return ok(true);
}

function book(
  host: UtilityHost,
  id: string,
  type: WorkspaceType,
  name: string,
  baseCurrency: CurrencyCode,
): Result<string, DomainError> {
  const allowed = grantWorkspace(host.deps.actor, id, type);
  if (!allowed.ok) {
    return allowed;
  }
  const created = host.deps.store.createWorkspace(host.deps.actor, {
    id,
    type,
    name,
    baseCurrency,
    themeKey: null,
    defaultAccountId: null,
    createdAt: host.deps.now(),
    archivedAt: null,
  });
  if (!created.ok) {
    return created;
  }
  return ok(id);
}

function internalAccounts(host: UtilityHost, workspaceId: string, baseCurrency: CurrencyCode, into: ColdStartValue["accounts"][number][]): Result<true, DomainError> {
  for (const item of INTERNAL) {
    const id = host.deps.entryId();
    const saved = host.deps.store.createAccount(host.deps.actor, {
      id,
      workspaceId,
      groupKind: item.kind,
      name: item.name,
      currency: baseCurrency,
      includeInNetWorth: false,
      openingBalanceMinor: 0,
      openingRateE6: 1_000_000,
      billingDay: null,
      dueDay: null,
      archivedAt: null,
      subtype: null,
      bankPresetCode: null,
      cardLast4: null,
      creditLimitMinor: null,
    });
    if (!saved.ok) {
      return saved;
    }
    into.push({ id, name: item.name, workspaceId, includeInNetWorth: false });
  }
  return ok(true);
}

function presetAccounts(
  host: UtilityHost,
  workspaceId: string,
  baseCurrency: CurrencyCode,
  codes: readonly string[],
  into: ColdStartValue["accounts"][number][],
): ScreenFailure | null {
  for (const code of codes) {
    const preset = findBankPreset(code);
    if (preset === null) {
      return fail(host.deps.requestId(), "不认识这个银行预设。");
    }
    const id = host.deps.entryId();
    const saved = host.deps.store.createAccount(host.deps.actor, {
      id,
      workspaceId,
      groupKind: preset.groupKind,
      name: preset.name,
      currency: preset.defaultCurrency,
      includeInNetWorth: true,
      openingBalanceMinor: 0,
      openingRateE6: crossRateE6(preset.defaultCurrency, baseCurrency),
      billingDay: null,
      dueDay: null,
      archivedAt: null,
      subtype: preset.subtype,
      bankPresetCode: preset.code,
      cardLast4: null,
      creditLimitMinor: null,
    });
    if (!saved.ok) {
      return fail(host.deps.requestId(), saved.error.message);
    }
    into.push({ id, name: preset.name, workspaceId, includeInNetWorth: true });
  }
  return null;
}

function asChoice(item: { readonly code: string; readonly name: string; readonly region: BankRegion; readonly defaultCurrency: CurrencyCode; readonly groupKind: GroupKind }): BankChoice {
  return { code: item.code, name: item.name, region: item.region, currency: item.defaultCurrency, groupKind: item.groupKind };
}

export function searchBanks(query: string, region: "all" | BankRegion): readonly BankChoice[] {
  const found = region === "all" ? searchBankPresets(query) : searchBankPresets(query, region);
  const credit = CREDIT_PRESETS.filter(item => (region === "all" || region === item.region) &&
    [item.name, item.code, ...item.aliases].some(alias => alias.includes(query.trim())));
  return [...credit, ...found].map(asChoice);
}

export function searchValuationAssets(query: string): readonly BankChoice[] {
  return searchValuationPresets(query).map(asChoice);
}

export function completeColdStart(host: UtilityHost, input: ColdStartInput): ColdStartValue | ScreenFailure {
  const requestId = host.deps.requestId();
  if (host.deps.actor.role === "accountant") {
    return fail(requestId, "会计角色严禁读取个人账本。");
  }
  const name = input.personalName.trim();
  const base = currencyOf(input.baseCurrency);
  if (name.length === 0 || base === null) {
    return fail(requestId, "请填写个人账本名称和本位币。");
  }
  if (host.workspaces().some((item) => item.type === "personal")) {
    return fail(requestId, "已经有个人账本。");
  }
  const personalId = host.deps.entryId();
  const personal = book(host, personalId, "personal", name, base);
  if (!personal.ok) {
    return fail(requestId, personal.error.message);
  }
  let companyId: string | null = null;
  const companyName = input.companyName?.trim() ?? "";
  if (companyName.length > 0) {
    companyId = host.deps.entryId();
    const company = book(host, companyId, "company", companyName, base);
    if (!company.ok) {
      return fail(requestId, company.error.message);
    }
  }
  const accounts: ColdStartValue["accounts"][number][] = [];
  for (const id of companyId === null ? [personalId] : [personalId, companyId]) {
    const seeded = internalAccounts(host, id, base, accounts);
    if (!seeded.ok) {
      return fail(requestId, seeded.error.message);
    }
  }
  const picked = presetAccounts(host, personalId, base, input.presetCodes, accounts);
  if (picked !== null) {
    return picked;
  }
  host.setCurrent(personalId);
  return { ok: true, personalId, companyId, accounts };
}

export function addCompanyBook(host: UtilityHost, name: string): ColdStartValue | ScreenFailure {
  const requestId = host.deps.requestId();
  const title = name.trim();
  const current = host.workspaces().find((item) => item.type === "personal") ?? host.current();
  if (title.length === 0 || current === null) {
    return fail(requestId, "请先有个人账本，再填写公司账本名称。");
  }
  if (host.workspaces().some((item) => item.type === "company")) {
    return fail(requestId, "已经有公司账本。");
  }
  const companyId = host.deps.entryId();
  const created = book(host, companyId, "company", title, current.baseCurrency);
  if (!created.ok) {
    return fail(requestId, created.error.message);
  }
  const accounts: ColdStartValue["accounts"][number][] = [];
  const seeded = internalAccounts(host, companyId, current.baseCurrency, accounts);
  if (!seeded.ok) {
    return fail(requestId, seeded.error.message);
  }
  return { ok: true, personalId: current.id, companyId, accounts };
}

export function createAccountFromPicker(host: UtilityHost, input: PickerInput): PickerValue | ScreenFailure {
  const requestId = host.deps.requestId();
  const workspace = host.current();
  if (workspace === null) {
    return fail(requestId, "还没有账本。");
  }
  const preset = input.presetCode === null || input.presetCode.length === 0 ? null : findAssetPreset(input.presetCode);
  if (input.presetCode !== null && input.presetCode.length > 0 && preset === null) {
    return fail(requestId, "不认识这个银行预设。");
  }
  const name = input.name.trim();
  const tail = input.last4.trim();
  if (name.length === 0) {
    return fail(requestId, "请填写账户名称。");
  }
  if (tail.length > 0 && !/^\d{4}$/.test(tail)) {
    return fail(requestId, "卡号尾号只能是 4 位数字，或留空。");
  }
  if (!GROUPS.includes(input.groupKind) || currencyOf(input.currency) === null) {
    return fail(requestId, "分组或币种不正确。");
  }
  const credit = input.groupKind === "liability";
  if (!credit && CREDIT_PRESETS.some(item => item.code === input.presetCode)) return fail(requestId, "信用账户请选择负债分组。");
  const day = (raw?: string) => !raw?.trim() ? null : /^(?:0?[1-9]|[12]\d|3[01])$/.test(raw.trim()) ? Number(raw) : 0;
  const billingDay = credit ? day(input.billingDayText) : null;
  const dueDay = credit ? day(input.dueDayText) : null;
  if (billingDay === 0 || dueDay === 0) return fail(requestId, "账单日和还款日请填写 1 至 31 的整数。");
  const limit = credit && input.creditLimitText?.trim() ? parseMinor(input.creditLimitText, minorScale(input.currency), false) : null;
  if (limit && !limit.ok) return fail(requestId, limit.error.message);
  const opening = parseMinor(input.openingBalanceText.trim().length === 0 ? "0" : input.openingBalanceText, minorScale(input.currency), true);
  if (!opening.ok) {
    return fail(requestId, opening.error.message);
  }
  const id = host.deps.entryId();
  const saved = host.deps.store.createAccount(host.deps.actor, {
    id,
    workspaceId: workspace.id,
    groupKind: input.groupKind,
    name,
    currency: input.currency,
    includeInNetWorth: input.includeInNetWorth,
    openingBalanceMinor: opening.value,
    openingRateE6: crossRateE6(input.currency, workspace.baseCurrency),
    billingDay,
    dueDay,
    archivedAt: null,
    subtype: preset?.subtype ?? null,
    bankPresetCode: preset?.code ?? null,
    cardLast4: tail.length === 0 ? null : tail,
    creditLimitMinor: limit?.value ?? null,
  });
  if (!saved.ok) {
    return fail(requestId, saved.error.message);
  }
  return { ok: true, accountId: id, name };
}

export function accountNamed(store: AppLedger, actor: ActorContext, workspaceId: string, name: string): string | null {
  const listed = store.listAccounts(actor, workspaceId);
  if (!listed.ok) {
    return null;
  }
  return listed.value.find((item) => item.name === name && item.archivedAt === null)?.id ?? null;
}
