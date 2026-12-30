interface ReferencedAccount {
  readonly id: string;
  readonly name: string;
}

export function prepareAssistantUtterance(text: string, accounts: readonly ReferencedAccount[], recentId?: string) {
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
  const byName = new Map<string, ReferencedAccount[]>();
  for (const account of accounts) {
    if (!account.name || !text.includes(account.name)) continue;
    const matches = byName.get(account.name) ?? [];
    matches.push(account);
    byName.set(account.name, matches);
  }
  let utterance = text;
  if (byName.size) {
    const names = [...byName.keys()].sort((left, right) => right.length - left.length);
    const literal = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    utterance = utterance.replace(new RegExp(literal.join("|"), "g"), name => {
      const matches = byName.get(name)!;
      return matches.length === 1 ? add(matches[0]!.id) : "【同名账户待核对】";
    });
  }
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
  return { utterance, references, recentAccountReference };
}
