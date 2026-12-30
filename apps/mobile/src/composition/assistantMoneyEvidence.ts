const digits = "零一二三四五六七八九";
const numerals = "零〇一二两三四五六七八九十百千万";
const digit = (text: string) => digits.indexOf(text.replace("两", "二").replace("〇", "零"));

function wholeNumber(text: string): number | null {
  if (/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(text)) return Number(text.replace(/,/g, ""));
  if (/^[零〇一二两三四五六七八九]+$/.test(text)) return Number([...text].map(digit).join(""));
  const units = new Map([["千", 1000], ["百", 100], ["十", 10]]);
  const parts = text.split("万");
  if (parts.length > 2 || !parts[0]) return null;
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
  // Keep each amount as an independent mention. A colloquial digit after 块 is the tenths place.
  const currency = new RegExp(
    `(?<![\\d.+-])([+-]?(?:[0-9]+(?:,[0-9]+)*(?:\\.[0-9]+)?|[${numerals}]+))\\s*(元|块)(?:([0-9零〇一二两三四五六七八九])角(?:([0-9零〇一二两三四五六七八九])分)?|([0-9零〇一二两三四五六七八九])分|(?![0-9零〇一二两三四五六七八九]{2})([0-9零〇一二两三四五六七八九]))?`, "g",
  );
  return [...source.normalize("NFKC").matchAll(currency)].map(match => {
    const [, spelling = "", unit, jiao, fen, onlyFen, shortJiao] = match;
    const parts = spelling.split(".");
    const whole = wholeNumber(parts[0]!);
    const part = (value: string | undefined) => value === undefined ? 0 : /^\d$/.test(value) ? Number(value) : digit(value);
    const decimal = parts[1];
    const fractions = decimal !== undefined
      ? /^\d{1,2}$/.test(decimal) && !(jiao || onlyFen || shortJiao) ? Number(decimal.padEnd(2, "0")) : NaN
      : shortJiao && unit !== "块" ? NaN : part(jiao ?? shortJiao) * 10 + part(fen ?? onlyFen);
    const minor = whole === null ? NaN : whole * 100 + fractions;
    return { text: match[0], minor: Number.isSafeInteger(minor) && minor > 0 ? minor : null, index: match.index };
  });
}
