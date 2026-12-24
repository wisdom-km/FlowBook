export interface BankTone {
  readonly fill: string;
  readonly ink: string;
}

export const BANK_PALETTE: Readonly<Record<string, BankTone>> = {
  icbc: { fill: "#C7000B", ink: "#FFFFFF" },
  abc: { fill: "#009174", ink: "#FFFFFF" },
  boc: { fill: "#B11116", ink: "#FFFFFF" },
  ccb: { fill: "#004F9F", ink: "#FFFFFF" },
  bocom: { fill: "#00367A", ink: "#FFFFFF" },
  cmb: { fill: "#E50012", ink: "#FFFFFF" },
  spdb: { fill: "#0D2F6B", ink: "#FFFFFF" },
  citic: { fill: "#D7000F", ink: "#FFFFFF" },
  cmbc: { fill: "#009B6B", ink: "#FFFFFF" },
  cib: { fill: "#004E97", ink: "#FFFFFF" },
  pab: { fill: "#FA6C00", ink: "#FFFFFF" },
  ceb: { fill: "#6C2B8A", ink: "#FFFFFF" },
  cgb: { fill: "#E60012", ink: "#FFFFFF" },
  psbc: { fill: "#007A3D", ink: "#FFFFFF" },
  webank: { fill: "#2F6BFF", ink: "#FFFFFF" },
  mybank: { fill: "#1677FF", ink: "#FFFFFF" },
  "hsbc-hk": { fill: "#DB0011", ink: "#FFFFFF" },
  "za-bank": { fill: "#00B37A", ink: "#FFFFFF" },
  bochk: { fill: "#C8102E", ink: "#FFFFFF" },
  "scb-hk": { fill: "#007A53", ink: "#FFFFFF" },
  mox: { fill: "#111111", ink: "#D6FF4A" },
  "citi-hk": { fill: "#003B70", ink: "#FFFFFF" },
  chase: { fill: "#117ACA", ink: "#FFFFFF" },
  bofa: { fill: "#012169", ink: "#FFFFFF" },
  amex: { fill: "#2E77BC", ink: "#FFFFFF" },
  "capital-one": { fill: "#D03027", ink: "#FFFFFF" },
  "citi-us": { fill: "#003B70", ink: "#FFFFFF" },
  mercury: { fill: "#5B4DFF", ink: "#FFFFFF" },
  wise: { fill: "#9FE870", ink: "#163300" },
  "wechat-balance": { fill: "#07C160", ink: "#FFFFFF" },
  "wechat-lqt": { fill: "#07C160", ink: "#FFFFFF" },
  alipay: { fill: "#1677FF", ink: "#FFFFFF" },
  yuebao: { fill: "#1677FF", ink: "#FFFFFF" },
  cash: { fill: "#0F766E", ink: "#FFFFFF" },
};

export function bankToneFor(code: string | null): BankTone | null {
  if (code === null) {
    return null;
  }
  return BANK_PALETTE[code] ?? null;
}

export function hasBankIcon(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(BANK_PALETTE, code);
}
