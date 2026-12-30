import type { AssistantToolCall } from "@flowbook/core";

export function canExecuteAssistantProposal(
  call: AssistantToolCall,
  utterance: string,
  references: ReadonlyMap<string, string>,
  recentReference?: string,
): boolean {
  const text = utterance.normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
  if (/(?:算了|取消|撤回|无需|不用|不要|不必|不想|不查|先不|别)/.test(text)) return false;
  if (call.name === "account.lookup") {
    const ref = call.arguments.reference;
    if (!references.has(ref)) return false;
    return new RegExp(`\\b${ref}\\b`).test(text)
      || (ref === recentReference && /(?:它|这张|那张|这笔|那个|刚才的|上一个)/.test(text));
  }
  if (!/(?:演练|模拟)/.test(text)) return false;
  const amounts = [...text.matchAll(/(?<![\d.+-])([+-]?[0-9]+(?:,[0-9]+)*(?:\.[0-9]+)?)\s*(?:人民币\s*)?元/g)];
  if (amounts.length !== 1) return false;
  const spelling = /^((?:[0-9]+|[1-9]\d{0,2}(?:,\d{3})+))(?:\.([0-9]{1,2}))?$/.exec(amounts[0]![1]!);
  if (!spelling) return false;
  const minor = Number(spelling[1]!.replace(/,/g, "") + (spelling[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(minor) && minor === call.arguments.amountMinor;
}

export function isModelExecutionClaim(value: string): boolean {
  const text = value.normalize("NFKC").replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "");
  const operation = "(?:记账|入账|流水|扣款|付款|还款|转账|提醒|录入|保存|撤销|新增|创建|删除|修改)";
  const completed = "(?:已经|已|成功|完成|办妥|搞定)";
  return new RegExp(`${completed}[^，。！？；]{0,12}${operation}|${operation}[^，。！？；]{0,8}${completed}|(?:我|本次)为你(?:完成|记录|处理|保存)`).test(text);
}
