import { parseIsoDate } from "../../domain/recurring";
import { readWireObject, stringToken, type WireObject } from "./assistantWire";

export const personalPostingWireKeys = [
  "source", "direction", "directionSource", "amountMinor", "amountSource",
  "currency", "accountRef", "creditRef", "date", "dateSource", "description", "commitment", "settlement", "scope",
] as const;

export interface PersonalPostingProposal {
  readonly kind: "personal-posting";
  readonly source: string;
  readonly direction: "income" | "expense" | "repayment";
  readonly directionSource: string;
  readonly amountMinor: number;
  readonly amountSource: string;
  readonly currency: "CNY";
  readonly accountRef: string;
  readonly creditRef?: string;
  readonly date?: string;
  readonly dateSource?: string;
  readonly description: string;
  readonly commitment: "explicit" | "uncertain";
  readonly settlement: "occurred" | "uncertain";
  readonly scope: "single" | "uncertain";
}

export function readPersonalPostingProposal(args: WireObject, source: string): PersonalPostingProposal | null {
  const expected = personalPostingWireKeys.length - (args.has("creditRef") ? 0 : 1) - (args.has("date") ? 0 : 2);
  if (args.size !== expected || args.has("date") !== args.has("dateSource")) return null;
  const string = (key: typeof personalPostingWireKeys[number]) => stringToken(args.get(key));
  const quote = (key: typeof personalPostingWireKeys[number]) => {
    const value = string(key);
    return typeof value === "string" && value.trim().length > 0 && value.length <= 120 ? value : null;
  };
  const direction = string("direction");
  const directionSource = quote("directionSource");
  const rawAmount = args.get("amountMinor");
  const amountMinor = typeof rawAmount === "string" && /^[1-9]\d*$/.test(rawAmount) ? Number(rawAmount) : 0;
  const amountSource = quote("amountSource");
  const currency = string("currency");
  const accountRef = string("accountRef");
  const creditRef = string("creditRef");
  if (direction === "repayment" ? (typeof creditRef !== "string" || !/^A[1-9]\d{0,3}$/.test(creditRef) || creditRef === accountRef)
    : args.has("creditRef")) return null;
  const date = string("date");
  const dateSource = quote("dateSource");
  const description = quote("description");
  const commitment = string("commitment");
  const settlement = string("settlement");
  const scope = string("scope");
  if (!source.trim() || source.length > 2000 || (direction !== "income" && direction !== "expense" && direction !== "repayment") ||
      !directionSource || !Number.isSafeInteger(amountMinor) || amountMinor <= 0 || !amountSource || currency !== "CNY" ||
      typeof accountRef !== "string" || !/^A[1-9]\d{0,3}$/.test(accountRef) || (args.has("date") && (typeof date !== "string" || !parseIsoDate(date).ok || !dateSource)) ||
      !description || (commitment !== "explicit" && commitment !== "uncertain") ||
      (settlement !== "occurred" && settlement !== "uncertain") || (scope !== "single" && scope !== "uncertain")) return null;
  return { kind: "personal-posting", source, direction, directionSource, amountMinor, amountSource, currency,
    accountRef, ...(typeof creditRef === "string" ? {creditRef} : {}), date: typeof date === "string" ? date : undefined, dateSource: dateSource ?? undefined, description, commitment, settlement, scope };
}

export type PersonalPostingReview =
  | { readonly verdict: "deny" }
  | { readonly verdict: "allow"; readonly direction: "income" | "expense" | "repayment"; readonly intent: "record";
      readonly settlement: "occurred"; readonly scope: "single"; readonly currency: "CNY" };

export function readPersonalPostingReview(text: string): PersonalPostingReview | null {
  const fields = readWireObject(text);
  if (!fields) return null;
  const verdict = stringToken(fields.get("verdict"));
  if (verdict === "deny" && fields.size === 1) return { verdict };
  const direction = stringToken(fields.get("direction"));
  if (fields.size !== 6 || verdict !== "allow" || (direction !== "income" && direction !== "expense" && direction !== "repayment") ||
      stringToken(fields.get("intent")) !== "record" || stringToken(fields.get("settlement")) !== "occurred" ||
      stringToken(fields.get("scope")) !== "single" || stringToken(fields.get("currency")) !== "CNY") return null;
  return { verdict, direction, intent: "record", settlement: "occurred", scope: "single", currency: "CNY" };
}
