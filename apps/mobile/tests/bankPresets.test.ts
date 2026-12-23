import { BANK_PRESETS, findBankPreset, searchBankPresets } from "@flowbook/core";
import { describe, expect, it } from "vitest";

const CN_NAMES = [
  "工商银行",
  "农业银行",
  "中国银行",
  "建设银行",
  "交通银行",
  "招商银行",
  "浦发银行",
  "中信银行",
  "民生银行",
  "兴业银行",
  "平安银行",
  "光大银行",
  "广发银行",
  "邮储银行",
  "微众银行",
  "网商银行",
];
const HK_NAMES = ["汇丰香港", "众安银行", "中银香港", "渣打香港", "Mox Bank", "花旗香港"];
const US_NAMES = ["摩根大通", "美国银行", "美国运通", "第一资本", "花旗美国", "Mercury"];
const WALLET_NAMES = ["微信零钱", "微信零钱通", "支付宝", "余额宝", "现金"];

describe("bank presets", () => {
  it("lists the mainland, Hong Kong, US, and wallet institutions once each", () => {
    const names = BANK_PRESETS.map((item) => item.name);
    expect(names).toEqual(expect.arrayContaining([...CN_NAMES, ...HK_NAMES, ...US_NAMES, ...WALLET_NAMES]));
    expect(new Set(BANK_PRESETS.map((item) => item.code)).size).toBe(BANK_PRESETS.length);
    expect(BANK_PRESETS.filter((item) => item.region === "CN").map((item) => item.name)).toEqual(
      expect.arrayContaining([...CN_NAMES, "微信零钱", "微信零钱通", "支付宝", "余额宝"]),
    );
    expect(BANK_PRESETS.filter((item) => item.region === "HK").map((item) => item.name)).toEqual(HK_NAMES);
    expect(BANK_PRESETS.filter((item) => item.region === "US").map((item) => item.name)).toEqual(US_NAMES);
    expect(findBankPreset("wise")?.region).toBe("GLOBAL");
    expect(findBankPreset("cash")?.region).toBe("GLOBAL");
  });

  it("searches Chinese, English, and short names without requiring the preset on a custom account", () => {
    expect(searchBankPresets("工行").map((item) => item.code)).toEqual(["icbc"]);
    expect(searchBankPresets("icbc").map((item) => item.code)).toEqual(["icbc"]);
    expect(searchBankPresets("HSBC").map((item) => item.code)).toEqual(["hsbc-hk"]);
    expect(searchBankPresets("chase").map((item) => item.code)).toEqual(["chase"]);
    expect(searchBankPresets("花旗").map((item) => item.code)).toEqual(["citi-hk", "citi-us"]);
    expect(searchBankPresets("花旗", "HK").map((item) => item.code)).toEqual(["citi-hk"]);
    expect(searchBankPresets("零钱通").map((item) => item.code)).toEqual(["wechat-lqt"]);
    expect(searchBankPresets("Cash").map((item) => item.code)).toEqual(["cash"]);
    expect(findBankPreset("wise")?.name).toBe("Wise");
    expect(searchBankPresets("TransferWise").map((item) => item.code)).toEqual(["wise"]);
    expect(searchBankPresets("万里汇")).toEqual([]);
    expect(findBankPreset("ICBC")?.name).toBe("工商银行");
    expect(findBankPreset("missing")).toBeNull();
    expect(searchBankPresets("", "US")).toHaveLength(US_NAMES.length);
  });
});
