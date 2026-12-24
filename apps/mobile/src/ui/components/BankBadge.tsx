import { BankGlyph } from "../icons/bankIcons";

interface BankBadgeProps {
  readonly bankPresetCode: string | null;
}

export function BankBadge(props: BankBadgeProps) {
  return <BankGlyph code={props.bankPresetCode} />;
}
