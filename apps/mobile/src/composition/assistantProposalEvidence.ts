import type { AssistantToolCall } from "@flowbook/core";
import { readMoneyMentions } from "./assistantMoneyEvidence";

export function hasAssistantProposalEvidence(call: AssistantToolCall, utterance: string, source: string,
  references: ReadonlyMap<string, string>, recentReference?: string, superseded?: string): boolean {
  if (!utterance.includes(source)) return false;
  if (call.name === "account.lookup") {
    const ref = call.arguments.reference;
    return references.has(ref) && (new RegExp(`\\b${ref}\\b`).test(source) || ref === recentReference);
  }
  const mentions = readMoneyMentions(utterance);
  const final = readMoneyMentions(source);
  if (final.length !== 1 || final[0]?.minor !== call.arguments.amountMinor) return false;
  if (!superseded) return mentions.length === 1 && mentions[0]?.minor === final[0].minor;
  if (mentions.length !== 2 || !utterance.includes(superseded)) return false;
  const prior = readMoneyMentions(superseded);
  // The original and final evidence must cover two distinct mentions in order.
  const earlier = mentions[0]!;
  const later = mentions[1]!;
  return prior.length === 1 && prior[0]?.minor !== null && prior[0]?.text === earlier.text &&
    final[0].text === later.text && later.minor === final[0].minor && earlier.minor !== later.minor &&
    utterance.indexOf(superseded) + superseded.length <= utterance.lastIndexOf(source);
}
