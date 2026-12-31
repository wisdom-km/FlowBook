import { localDay, parseIsoDate, type PersonalPostingProposal, type PersonalPostingReview } from "@flowbook/core";
import { readMoneyMentions } from "./assistantMoneyEvidence";
import { reminderDateMentions, reminderDatesIn } from "./reminderTimeEvidence";

function dateOf(source: string, sentAt: string): string | undefined {
  const quote = source.trim().normalize("NFKC");
  if (parseIsoDate(quote).ok) return quote;
  if (quote === "昨天") {
    const local = new Date(sentAt);
    local.setDate(local.getDate() - 1);
    return localDay(local);
  }
  const dates = reminderDatesIn(quote, sentAt);
  return dates.length === 1 ? dates[0] : undefined;
}

export function personalPostingDate(decision: PersonalPostingProposal, utterance: string, sentAt: string): string | null {
  if (decision.source !== utterance || decision.commitment !== "explicit" || decision.settlement !== "occurred" ||
      decision.scope !== "single" || /【隐私|【尾号待核对】|【同名账户待核对】/.test(utterance)) return null;
  const amounts = readMoneyMentions(utterance);
  if (amounts.length !== 1 || amounts[0]?.text.trim() !== decision.amountSource.normalize("NFKC").trim() ||
      amounts[0]?.minor !== decision.amountMinor ||
      !utterance.includes(decision.directionSource) || !utterance.includes(decision.description)) return null;
  const refs = [...new Set(utterance.match(/A[1-9]\d{0,3}(?!\d)/g))];
  if (refs.length !== 1 || refs[0] !== decision.accountRef) return null;
  const today = localDay(new Date(sentAt));
  const normalized = utterance.normalize("NFKC");
  const evidence = new Set(reminderDateMentions(normalized).map(match => dateOf(match[0], sentAt)));
  if (normalized.includes("昨天")) evidence.add(dateOf("昨天", sentAt));
  if (decision.dateSource === undefined) return !decision.date && evidence.size === 0 ? today : null;
  const date = dateOf(decision.dateSource, sentAt);
  return date && decision.date === date && normalized.includes(decision.dateSource.normalize("NFKC")) &&
    date <= today && evidence.size === 1 && evidence.has(date) ? date : null;
}

export function confirmedPostingReview(review: PersonalPostingReview | null, proposal: PersonalPostingProposal): boolean {
  return review?.verdict === "allow" && review.direction === proposal.direction && review.scope === "single" &&
    review.settlement === "occurred" && review.intent === "record" && review.currency === proposal.currency;
}
