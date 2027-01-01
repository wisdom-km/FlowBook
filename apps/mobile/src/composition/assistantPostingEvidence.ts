import { localDay, parseIsoDate, type PersonalPostingProposal, type PersonalPostingReview } from "@flowbook/core";
import { hasForeignUnit } from "./assistantForeignPayment";
import { readMoneyMentions } from "./assistantMoneyEvidence";
import { reminderDateMentions, reminderDatesIn } from "./reminderTimeEvidence";

export function dateOf(source: string, sentAt: string): string | undefined {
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

export function postingEvidence(decision: PersonalPostingProposal, utterance: string, sentAt: string) {
  if (decision.source !== utterance || decision.commitment !== "explicit" || decision.settlement !== "occurred" ||
      decision.scope !== "single" || /【隐私|【尾号待核对】|【同名账户待核对】/.test(utterance)) return {failureCode:"posting_scope_evidence"};
  // Preserve character offsets but keep account reference digits out of adjacent monetary spans.
  const refs = [...new Set(utterance.match(/A[1-9]\d{0,3}(?!\d)/g))];
  const moneyText = (value:string) => refs.reduce((s, ref) => s.split(ref).join(" ".repeat(ref.length)),value);
  const amounts = readMoneyMentions(moneyText(utterance));
  const quote = decision.amountSource.normalize("NFKC").trim();
  const quoted = readMoneyMentions(moneyText(quote));
  const start = utterance.normalize("NFKC").indexOf(quote);
  // The model may include adjacent words. Match the whole numeric span at its true position.
  if (hasForeignUnit(utterance) || start < 0 || amounts.length !== 1 || quoted.length !== 1 ||
      !amounts[0] || !quoted[0] || start + quoted[0].index !== amounts[0].index ||
      quoted[0].text !== amounts[0].text || amounts[0].minor !== decision.amountMinor ||
      quoted[0].minor !== decision.amountMinor) return {failureCode:"posting_amount_evidence"};
  // Repayment descriptions are constructed locally from the verified destination, never from model text.
  if (!utterance.includes(decision.directionSource) ||
      (decision.direction !== "repayment" && !utterance.includes(decision.description))) {
    return {failureCode:"posting_quote_evidence"};
  }
  if (decision.direction === "repayment") {
    if (refs.length !== 2 || !refs.includes(decision.accountRef) || !decision.creditRef ||
        !refs.includes(decision.creditRef) || decision.accountRef === decision.creditRef) return {failureCode:"posting_pair_evidence"};
  } else if (refs.length !== 1 || refs[0] !== decision.accountRef) return {failureCode:"posting_account_evidence"};
  const date = personalPostingDate(decision, utterance, sentAt);
  return date ? { date } : {failureCode:"posting_date_evidence"};
}

function personalPostingDate(decision: PersonalPostingProposal, utterance: string, sentAt: string) {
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
