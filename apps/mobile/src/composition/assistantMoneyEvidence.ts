const digits = "零一二三四五六七八九";
const numerals = "零〇一二两三四五六七八九十百千万";
const digit = (text: string) => digits.indexOf(text.replace("两", "二").replace("〇", "零"));

function wholeNumber(text: string): number | null {
  if (/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(text)) return Number(text.replace(/,/g, ""));
  if (/^[零〇一二两三四五六七八九]+$/.test(text)) return Number([...text].map(digit).join(""));
  const units = new Map([["千", 1000], ["百", 100], ["十", 10]]);
  const parts = text.split("万");
  if (parts.length > 2 || !parts[0] || /[万千百][一二两三四五六七八九]$/.test(text)) return null;
  const section = (value: string) => {
    if (!value) return 0;
    if (!/^(?:[一二两三四五六七八九]千)?(?:[零〇]?[一二两三四五六七八九]百)?(?:[零〇]?[一二两三四五六七八九]?十)?(?:[零〇]?[一二两三四五六七八九])?$/.test(value)) return null;
    let total = 0;
    let carry = 0;
    for (const char of value) {
      const unit = units.get(char);
      if (unit) { total += (carry || 1) * unit; carry = 0; }
      else carry = digit(char);
    }
    return total + carry;
  };
  const major = section(parts[0]!);
  const minor = section(parts[1] ?? "");
  return major === null || minor === null ? null : parts.length === 1 ? major : major * 10000 + minor;
}

export function readMoneyMentions(source: string) {
  // Consume the entire amount-shaped span before accepting its spelling.
  const numeral = "0-9" + numerals;
  const amount = new RegExp(
    `(?<![${numeral}.点+-])([+-]?(?:[0-9]+(?:,[0-9]+)*(?:\\.[0-9]+)?|[${numerals}]+(?:点[${numerals}]+)?))\\s*(元|块)((?:\\s*[${numeral}]+(?:角|毛|分)?)+)?`, "g",
  );
  const fractionDigit = "[0-9零〇一二两三四五六七八九]";
  const fractionalUnits = new RegExp(`^(${fractionDigit})(?:角|毛)(?:(?:零|〇|0)?(${fractionDigit})分?)?$|^(?:零|〇|0)?(${fractionDigit})分$`);
  const singleDigit = new RegExp(`^${fractionDigit}$`);
  const part = (value: string | undefined) => value === undefined ? 0 : /^\d$/.test(value) ? Number(value) : digit(value);
  return [...source.normalize("NFKC").matchAll(amount)].map(match => {
    const [, spelling = "", unit, suffix = ""] = match;
    const [base = "", decimal] = spelling.split(/[.点]/);
    const whole = wholeNumber(base);
    const fraction = suffix.replace(/\s/g, "");
    const units = fractionalUnits.exec(fraction);
    let fractions = 0;
    if (decimal !== undefined) {
      const decimalDigits = [...decimal].map(part);
      fractions = fraction || decimalDigits.length > 2 || decimalDigits.some(value => value < 0)
        ? NaN : Number(decimalDigits.join("").padEnd(2, "0"));
    } else if (units) {
      fractions = part(units[1]) * 10 + part(units[2] ?? units[3]);
    } else if (fraction) {
      fractions = unit === "块" && singleDigit.test(fraction) ? part(fraction) * 10 : NaN;
    }
    const minor = whole === null ? NaN : whole * 100 + fractions;
    return { text: match[0], minor: Number.isSafeInteger(minor) && minor > 0 ? minor : null, index: match.index };
  });
}
