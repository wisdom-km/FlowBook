export const BANK_MARKS: Readonly<Record<string, readonly string[]>> = {
  icbc: ["M8 12 H24", "M8 16 H24", "M8 20 H24"],
  abc: ["M16 8 V24", "M16 14 C12 12 10 18 12 22", "M16 14 C20 12 22 18 20 22"],
  boc: ["M16 16 m-7 0 a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0", "M13 13 H19 V19 H13 Z"],
  ccb: ["M16 7 L25 16 L16 25 L7 16 Z"],
  bocom: ["M16 8 V24", "M8 16 H24", "M11 11 L21 21", "M21 11 L11 21"],
  cmb: ["M7 18 C11 12 13 12 16 16 C19 20 21 20 25 14"],
  spdb: ["M8 22 L13 10 L16 18 L19 10 L24 22"],
  citic: ["M16 16 m-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0", "M16 16 m-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0"],
  cmbc: ["M11 20 C11 12 16 10 16 16 C16 22 21 20 21 12"],
  cib: ["M8 22 L16 8 L24 22", "M11 17 H21"],
  pab: ["M16 7 L24 11 V17 C24 22 20 25 16 26 C12 25 8 22 8 17 V11 Z"],
  ceb: ["M16 8 V12", "M16 20 V24", "M8 16 H12", "M20 16 H24", "M16 16 m-4 0 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0"],
  cgb: ["M8 20 C12 10 20 10 24 20", "M10 16 H22"],
  psbc: ["M9 11 H23 V21 H9 Z", "M9 15 H23", "M13 11 V21"],
  webank: ["M10 10 H14 V14 H10 Z", "M18 10 H22 V14 H18 Z", "M10 18 H14 V22 H10 Z", "M18 18 H22 V22 H18 Z"],
  mybank: ["M16 8 L22 20 H10 Z", "M12 22 H20"],
  "hsbc-hk": ["M16 7 L23 11 L23 21 L16 25 L9 21 L9 11 Z"],
  "za-bank": ["M9 10 H23 L9 22 H23"],
  bochk: ["M10 10 H22 V22 H10 Z", "M10 16 H22", "M16 10 V22"],
  "scb-hk": ["M8 20 L16 9 L24 20", "M12 20 H20", "M14 20 V23 H18 V20"],
  mox: ["M9 22 V10 H15 C20 10 20 16 15 16 H9", "M15 16 L23 22"],
  "citi-hk": ["M8 20 C12 8 20 8 24 20", "M16 12 V22"],
  chase: ["M16 6 L22 8 L26 14 L26 18 L22 24 L16 26 L10 24 L6 18 L6 14 L10 8 Z"],
  bofa: ["M8 10 H24", "M8 16 H24", "M8 22 H24", "M12 8 V24"],
  amex: ["M9 10 H23 V22 H9 Z", "M9 15 H23"],
  "capital-one": ["M10 8 L22 24", "M16 8 V24"],
  "citi-us": ["M8 18 C12 8 20 8 24 18", "M12 20 H20"],
  mercury: ["M16 16 m-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0", "M16 8 V16 L21 19"],
  wise: ["M8 10 L16 22 L24 10", "M11 10 H21"],
  "wechat-balance": ["M10 15 a5 4 0 1 0 10 0 a5 4 0 1 0 -10 0", "M14 18 L16 23 L18 18"],
  "wechat-lqt": ["M9 15 a4 3.5 0 1 0 8 0 a4 3.5 0 1 0 -8 0", "M18 12 H24", "M21 9 V15"],
  alipay: ["M9 11 H23", "M16 11 V23", "M9 16 H23", "M12 16 L10 23", "M20 16 L22 23"],
  yuebao: ["M16 16 m-7 0 a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0", "M16 11 V21", "M12 14 H20"],
  cash: ["M8 12 H24 V22 H8 Z", "M16 17 m-2.5 0 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0"],
};

export function hasBankMark(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(BANK_MARKS, code);
}

export function bankMarkPaths(code: string | null): readonly string[] {
  if (code === null) {
    return [];
  }
  return BANK_MARKS[code] ?? [];
}
