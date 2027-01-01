import type { GroupKind } from "./ledgerTypes";
import type { CurrencyCode } from "./money";

export type BankRegion = "CN" | "HK" | "US" | "GLOBAL";

export interface BankPreset {
  readonly code: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly region: BankRegion;
  readonly defaultCurrency: CurrencyCode;
  readonly groupKind: GroupKind;
  readonly subtype: string;
  readonly iconKey: string;
}

function preset(
  code: string,
  name: string,
  aliases: readonly string[],
  region: BankRegion,
  defaultCurrency: CurrencyCode,
  groupKind: GroupKind,
  subtype: string,
): BankPreset {
  return { code, name, aliases, region, defaultCurrency, groupKind, subtype, iconKey: `bank.${code}` };
}

const CN = "CN" as const;
const HK = "HK" as const;
const US = "US" as const;
const GLOBAL = "GLOBAL" as const;
const BANK = "bank" as const;
const LIQUID = "liquid" as const;

export const BANK_PRESETS: readonly BankPreset[] = [
  preset("icbc", "工商银行", ["ICBC", "工行", "Industrial and Commercial Bank of China"], CN, "CNY", LIQUID, BANK),
  preset("abc", "农业银行", ["ABC", "农行", "Agricultural Bank of China"], CN, "CNY", LIQUID, BANK),
  preset("boc", "中国银行", ["BOC", "中行", "Bank of China"], CN, "CNY", LIQUID, BANK),
  preset("ccb", "建设银行", ["CCB", "建行", "China Construction Bank"], CN, "CNY", LIQUID, BANK),
  preset("bocom", "交通银行", ["BOCOM", "交行", "Bank of Communications"], CN, "CNY", LIQUID, BANK),
  preset("cmb", "招商银行", ["CMB", "招行", "China Merchants Bank"], CN, "CNY", LIQUID, BANK),
  preset("spdb", "浦发银行", ["SPDB", "浦发", "Shanghai Pudong Development Bank"], CN, "CNY", LIQUID, BANK),
  preset("citic", "中信银行", ["CITIC", "中信", "China CITIC Bank"], CN, "CNY", LIQUID, BANK),
  preset("cmbc", "民生银行", ["CMBC", "民生", "China Minsheng Bank"], CN, "CNY", LIQUID, BANK),
  preset("cib", "兴业银行", ["CIB", "兴业", "Industrial Bank"], CN, "CNY", LIQUID, BANK),
  preset("pab", "平安银行", ["PAB", "平安", "Ping An Bank"], CN, "CNY", LIQUID, BANK),
  preset("ceb", "光大银行", ["CEB", "光大", "China Everbright Bank"], CN, "CNY", LIQUID, BANK),
  preset("cgb", "广发银行", ["CGB", "广发", "China Guangfa Bank"], CN, "CNY", LIQUID, BANK),
  preset("psbc", "邮储银行", ["PSBC", "邮储", "邮政储蓄", "Postal Savings Bank of China"], CN, "CNY", LIQUID, BANK),
  preset("webank", "微众银行", ["WeBank", "微众"], CN, "CNY", LIQUID, BANK),
  preset("mybank", "网商银行", ["MYbank", "网商"], CN, "CNY", LIQUID, BANK),
  preset("hsbc-hk", "汇丰香港", ["HSBC", "HSBC HK", "汇丰"], HK, "HKD", LIQUID, BANK),
  preset("za-bank", "众安银行", ["ZA Bank", "ZA", "众安"], HK, "HKD", LIQUID, BANK),
  preset("bochk", "中银香港", ["BOCHK", "Bank of China Hong Kong"], HK, "HKD", LIQUID, BANK),
  preset("scb-hk", "渣打香港", ["Standard Chartered", "Standard Chartered HK", "SCB", "渣打"], HK, "HKD", LIQUID, BANK),
  preset("mox", "Mox Bank", ["Mox"], HK, "HKD", LIQUID, BANK),
  preset("citi-hk", "花旗香港", ["Citibank HK", "Citi HK"], HK, "HKD", LIQUID, BANK),
  preset("chase", "摩根大通", ["Chase", "JPMorgan Chase", "大通"], US, "USD", LIQUID, BANK),
  preset("bofa", "美国银行", ["Bank of America", "BofA", "BoA"], US, "USD", LIQUID, BANK),
  preset("amex", "美国运通", ["American Express", "Amex", "运通"], US, "USD", "liability", "charge_card"),
  preset("capital-one", "第一资本", ["Capital One", "CapOne"], US, "USD", LIQUID, BANK),
  preset("citi-us", "花旗美国", ["Citibank", "Citibank US", "Citi"], US, "USD", LIQUID, BANK),
  preset("mercury", "Mercury", ["Mercury Bank"], US, "USD", LIQUID, BANK),
  preset("wise", "Wise", ["TransferWise", "Wise Account"], GLOBAL, "USD", LIQUID, BANK),
  preset("wechat-balance", "微信零钱", ["微信", "微信支付", "WeChat Pay", "零钱"], CN, "CNY", LIQUID, "wallet"),
  preset("wechat-lqt", "微信零钱通", ["零钱通"], CN, "CNY", "valuation", "money_fund"),
  preset("alipay", "支付宝", ["Alipay"], CN, "CNY", LIQUID, "wallet"),
  preset("yuebao", "余额宝", ["Yu'e Bao"], CN, "CNY", "valuation", "money_fund"),
  preset("cash", "现金", ["Cash"], GLOBAL, "CNY", LIQUID, "cash"),
];

function fold(value: string): string {
  return value.trim().toLowerCase();
}

export function findBankPreset(code: string): BankPreset | null {
  const needle = fold(code);
  return BANK_PRESETS.find((item) => fold(item.code) === needle) ?? null;
}

export function searchBankPresets(query: string, region?: BankRegion): readonly BankPreset[] {
  const needle = fold(query);
  return BANK_PRESETS.filter((item) => {
    if (region !== undefined && item.region !== region) {
      return false;
    }
    if (needle.length === 0) {
      return true;
    }
    if (fold(item.name).includes(needle) || fold(item.code).includes(needle)) {
      return true;
    }
    return item.aliases.some((alias) => fold(alias).includes(needle));
  });
}

export const CREDIT_PRESETS: readonly BankPreset[] = [
  preset("credit-card", "信用卡", ["贷记卡", "信用卡账户"], CN, "CNY", "liability", "credit_card"),
  preset("huabei", "花呗", ["支付宝花呗"], CN, "CNY", "liability", "consumer_credit"),
  preset("jd-credit", "京东白条", ["白条"], CN, "CNY", "liability", "consumer_credit"),
  preset("douyin-credit", "抖音钱包（信用额度）", ["抖音钱包", "抖音月付"], CN, "CNY", "liability", "consumer_credit"),
];

const VALUATION = "valuation" as const;

function listedPreset(code: string): BankPreset {
  const found = findBankPreset(code);
  if (found === null) {
    throw new Error(`缺少预设 ${code}`);
  }
  return found;
}

export const VALUATION_PRESETS: readonly BankPreset[] = [
  preset("gold", "黄金", ["Gold", "实物黄金", "积存金", "黄金ETF"], CN, "CNY", VALUATION, "precious_metal"),
  preset("fund-dca", "基金定投", ["定投", "指数基金", "ETF", "DCA", "基金"], CN, "CNY", VALUATION, "fund_dca"),
  preset("cn-stock", "A股股票", ["股票", "A股", "证券", "沪深"], CN, "CNY", VALUATION, "equity"),
  preset("us-hk-stock", "美股 / 港股", ["美股", "港股", "富途", "盈透", "IBKR", "老虎"], GLOBAL, "USD", VALUATION, "equity"),
  preset("options", "期权 / 衍生品", ["期权", "Options", "美股期权", "衍生品"], GLOBAL, "USD", VALUATION, "options"),
  preset("fixed-deposit", "定期存款 / 大额存单", ["定期", "存单", "定期存款", "大额存单", "CD"], CN, "CNY", VALUATION, "fixed_deposit"),
  preset("crypto-alt", "数字资产", ["加密", "Crypto", "BTC", "ETH", "USDT"], GLOBAL, "USD", VALUATION, "crypto"),
  preset("fixed-asset", "固定资产（房产/车辆）", ["房产", "车辆", "固定资产", "不动产"], CN, "CNY", VALUATION, "fixed_asset"),
  listedPreset("wechat-lqt"),
  listedPreset("yuebao"),
];

export function searchValuationPresets(query: string): readonly BankPreset[] {
  const needle = fold(query);
  return VALUATION_PRESETS.filter((item) => {
    if (needle.length === 0) {
      return true;
    }
    if (fold(item.name).includes(needle) || fold(item.code).includes(needle)) {
      return true;
    }
    return item.aliases.some((alias) => fold(alias).includes(needle));
  });
}

export function findAssetPreset(code: string): BankPreset | null {
  return findBankPreset(code) ?? CREDIT_PRESETS.find(item => item.code === code) ?? VALUATION_PRESETS.find((item) => fold(item.code) === fold(code)) ?? null;
}
