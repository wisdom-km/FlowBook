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
  "credit-card": { fill: "#314569", ink: "#FFFFFF" },
  huabei: { fill: "#1364D9", ink: "#FFFFFF" },
  "jd-credit": { fill: "#C51C27", ink: "#FFFFFF" },
  "douyin-credit": { fill: "#111111", ink: "#FFFFFF" },
  alipay: { fill: "#1677FF", ink: "#FFFFFF" },
  yuebao: { fill: "#1677FF", ink: "#FFFFFF" },
  cash: { fill: "#0F766E", ink: "#FFFFFF" },
  gold: { fill: "#D97706", ink: "#FFFFFF" },
  "fund-dca": { fill: "#4F46E5", ink: "#FFFFFF" },
  "cn-stock": { fill: "#DC2626", ink: "#FFFFFF" },
  "us-hk-stock": { fill: "#0369A1", ink: "#FFFFFF" },
  options: { fill: "#7C3AED", ink: "#FFFFFF" },
  "fixed-deposit": { fill: "#047857", ink: "#FFFFFF" },
  "crypto-alt": { fill: "#334155", ink: "#FFFFFF" },
  "fixed-asset": { fill: "#92400E", ink: "#FFFFFF" },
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

export const BANK_SHORT: Readonly<Record<string, string>> = {
  icbc: "工行",
  abc: "农行",
  boc: "中行",
  ccb: "建行",
  bocom: "交行",
  cmb: "招行",
  spdb: "浦发",
  citic: "中信",
  cmbc: "民生",
  cib: "兴业",
  pab: "平安",
  ceb: "光大",
  cgb: "广发",
  psbc: "邮储",
  webank: "微众",
  mybank: "网商",
  "hsbc-hk": "汇丰",
  "za-bank": "众安",
  bochk: "中银",
  "scb-hk": "渣打",
  mox: "Mox",
  "citi-hk": "花旗",
  chase: "Chase",
  bofa: "BoA",
  amex: "Amex",
  "capital-one": "C1",
  "citi-us": "花旗",
  mercury: "Merc",
  wise: "Wise",
  "wechat-balance": "微信",
  "wechat-lqt": "零钱通",
  "credit-card": "信用卡", huabei: "花呗", "jd-credit": "京东白条", "douyin-credit": "抖音钱包",
  alipay: "支",
  yuebao: "余额宝",
  cash: "现金",
  gold: "黄金",
  "fund-dca": "定投",
  "cn-stock": "A股",
  "us-hk-stock": "美港",
  options: "期权",
  "fixed-deposit": "定期",
  "crypto-alt": "加密",
  "fixed-asset": "固产",
};

export function bankShort(code: string | null): string {
  if (code === null) {
    return "户";
  }
  return BANK_SHORT[code] ?? "户";
}
