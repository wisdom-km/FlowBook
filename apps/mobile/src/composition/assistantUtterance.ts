import { CREDIT_PRESETS, type Account } from "@flowbook/core";
import type { AppControllerDeps } from "./appControllerTypes";

export function prepareAccountContext(deps: AppControllerDeps, accounts: readonly Account[], text: string,
  recent?: string, prior?: readonly string[]) {
  const creditIds = new Set<string>();
  const tails = new Map<string,string | null>();
  const profiles = accounts.length ? deps.store.readAccountProfiles?.(deps.actor, accounts[0]!.workspaceId) : undefined;
  const cache = profiles?.ok ? new Map(profiles.value.map(profile => [profile.id,profile])) : undefined;
  const aliases = accounts.flatMap(account => {
    const cached = cache?.get(account.id);
    const profile = cached ? {ok:true, value:cached} as const : deps.store.readAccountProfile(deps.actor, account.id);
    if (!profile.ok) return [];
    tails.set(account.id, profile.value.cardLast4);
    if (account.groupKind !== "liability") return [];
    const preset = CREDIT_PRESETS.find(item => item.code === profile.value.bankPresetCode);
    if (!preset) return [];
    creditIds.add(account.id);
    return [preset.name,...preset.aliases].filter(name => name !== account.name)
      .map(name => ({id:account.id, name}));
  });
  const request = prepareAssistantUtterance(text, [...accounts,...aliases], recent, id => tails.get(id) ?? null, prior);
  return { request, creditIds };
}

interface ReferencedAccount {
  readonly id: string;
  readonly name: string;
}

export function prepareAssistantUtterance(text: string, accounts: readonly ReferencedAccount[], recentId?: string, tailOf?: (id: string) => string | null, priorIds: readonly string[] = []) {
  if (text.length > 2000 || /\bA[1-9]\d{0,3}\b/.test(text)) return null;
  const references = new Map<string, string>();
  const aliases = new Map<string, string>();
  const add = (id: string) => {
    const existing = aliases.get(id);
    if (existing) return existing;
    const ref = "A" + (references.size + 1);
    references.set(ref, id);
    aliases.set(id, ref);
    return ref;
  };
  let ambiguousAccount = false;
  const byName = new Map<string, ReferencedAccount[]>();
  for (const account of accounts) {
    if (!account.name || !text.includes(account.name)) continue;
    const matches = byName.get(account.name) ?? [];
    matches.push(account);
    byName.set(account.name, matches);
  }
  const tailList = /(?:尾号|末四位|后四位)\s*(?:分别\s*)?(?:是|为|[:：])?\s*([0-9０-９零〇一二三四五六七八九]{4}(?:\s*[、和与及,，]\s*[0-9０-９零〇一二三四五六七八九]{4})*)(?![0-9０-９零〇一二三四五六七八九])/g;
  const digits = (part: string) => part.normalize("NFKC").replace(/[零〇一二三四五六七八九]/g,
    digit => digit === "〇" ? "0" : String("零一二三四五六七八九".indexOf(digit)));
  const tailAccountIds = new Set<string>();
  let utterance = text.replace(tailList, (_, list: string) => list.replace(/[0-9０-９零〇一二三四五六七八九]{4}/g, part => {
    const matches = tailOf ? [...new Set(accounts.filter(account => tailOf(account.id) === digits(part)).map(account => account.id))] : [];
    if (matches.length !== 1) return "【尾号待核对】";
    const id = matches[0]!;
    tailAccountIds.add(id);
    return add(id);
  }));
  utterance = utterance.replace(/(?:尾号|末四位|后四位)\s*(?:分别\s*)?(?:是|为|[:：])?\s*[0-9０-９零〇一二三四五六七八九]+/g,
    "【尾号待核对】");
  if (byName.size) {
    const names = [...byName.keys()].sort((left, right) => right.length - left.length);
    const literal = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    utterance = utterance.replace(new RegExp(literal.join("|"), "g"), (name, offset: number, input: string) => {
      const matches = byName.get(name)!;
      // Keep a temporary id and a neighbouring number in separate tokens.
      const after = input[offset + name.length]?.normalize("NFKC");
      const suffix = after && ("0123456789A".includes(after)) ? " " : "";
      const prefix = offset && "0123456789".includes(input[offset - 1]!) ? " " : "";
      const qualified = matches.filter(account => tailAccountIds.has(account.id));
      if (qualified.length && qualified.length === tailAccountIds.size) return prefix + qualified.map(account => add(account.id)).join("、") + suffix;
      if (matches.length === 1) return prefix + add(matches[0]!.id) + suffix;
      ambiguousAccount = true;
      return "【同名账户待核对】";
    });
  }
  const priorReferences = priorIds.filter(id => accounts.some(account => account.id === id)).map(add);
  const recentAccountReference = recentId && accounts.some(account => account.id === recentId) ? add(recentId) : undefined;
  // Protect known identifiers without normalizing or dropping the surrounding text.
  let index = 0;
  const redact = () => "【隐私" + ++index + "】";
  utterance = utterance
    .replace(/[\w.+%-]+@[\w.-]+\.[A-Za-z]{2,}/g, redact)
    .replace(/(?<!\d)(?:\+?86[ -]?)?1[3-9]\d{9}(?!\d)|(?<!\d)\d(?:[ -]?\d){11,18}(?:[Xx])?(?!\d)/g, redact)
    .replace(/((?:我叫|姓名[为是：:]?)(?:\s*))([\p{Script=Han}·]{2,12}|[A-Za-z]+(?:\s+[A-Za-z]+){0,3})(?=[，,。；;！？!?\s]|$)/gu,
      (_, label: string) => label + redact());
  if (/https?:\/\/|[\w.+%-]+@|(?:密码|验证码|密钥|住址|详细地址|身份证|银行卡号)\s*(?:是|为|[:：])/i.test(utterance)) return null;
  return { utterance, references, recentAccountReference, priorReferences, ambiguousAccount };
}
