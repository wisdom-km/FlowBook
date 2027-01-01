import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { currencyMarkOf } from "../src/ui/tokens/currencyPalette";

const here = path.dirname(fileURLToPath(import.meta.url));

function source(rel: string): string {
  return readFileSync(path.join(here, "..", rel), "utf8");
}

function pathData(xml: string): string[] {
  return [...xml.matchAll(/android:pathData="([^"]+)"/g)].map((match) => match[1] ?? "");
}

function pathPoints(data: string): Array<{ x: number; y: number }> {
  const tokens = data.match(/[a-zA-Z]|-?\d*\.?\d+/g) ?? [];
  const points: Array<{ x: number; y: number }> = [];
  let index = 0;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const take = (): number => Number(tokens[index++] ?? "NaN");
  while (index < tokens.length) {
    const command = tokens[index++] ?? "";
    const relative = command === command.toLowerCase();
    const op = command.toUpperCase();
    if (op === "M" || op === "L") {
      const nextX = take();
      const nextY = take();
      x = relative ? x + nextX : nextX;
      y = relative ? y + nextY : nextY;
      if (op === "M") {
        startX = x;
        startY = y;
      }
      points.push({ x, y });
    } else if (op === "H") {
      const nextX = take();
      x = relative ? x + nextX : nextX;
      points.push({ x, y });
    } else if (op === "V") {
      const nextY = take();
      y = relative ? y + nextY : nextY;
      points.push({ x, y });
    } else if (op === "Q") {
      const cx = take();
      const cy = take();
      const nextX = take();
      const nextY = take();
      points.push({ x: relative ? x + cx : cx, y: relative ? y + cy : cy });
      x = relative ? x + nextX : nextX;
      y = relative ? y + nextY : nextY;
      points.push({ x, y });
    } else if (op === "A") {
      take();
      take();
      take();
      take();
      take();
      const nextX = take();
      const nextY = take();
      x = relative ? x + nextX : nextX;
      y = relative ? y + nextY : nextY;
      points.push({ x, y });
    } else if (op === "Z") {
      x = startX;
      y = startY;
    }
  }
  return points;
}

describe("phase 9 ui v3 contract", () => {
  it("uses one 48dp top bar with 76dp slots on the four tabs", () => {
    const bar = source("src/ui/components/ScreenTopBar.tsx");
    expect(bar).toContain("height: 48");
    expect(bar).toContain("width: 76");
    expect(bar).toContain('fontSize: 20');
    expect(bar).toContain('fontWeight: "700"');
    for (const file of [
      "src/ui/screens/AiHomeScreen.tsx",
      "src/ui/screens/LedgerCalendarScreen.tsx",
      "src/ui/screens/FinanceHubPersonalScreen.tsx",
      "src/ui/screens/FinanceHubCompanyScreen.tsx",
      "src/ui/screens/AssetsOverviewScreen.tsx",
    ]) {
      expect(source(file)).toContain("ScreenTopBar");
    }
    expect(source("src/ui/screens/LedgerStreamScreen.tsx")).not.toContain("ScreenTopBar");
    expect(source("src/ui/screens/FinanceHubPersonalScreen.tsx")).toContain('title="账务"');
    expect(source("src/ui/screens/FinanceHubCompanyScreen.tsx")).toContain(">账务<");
    expect(source("src/ui/screens/FinanceHubCompanyScreen.tsx")).toContain(">公司<");
    expect(source("src/ui/screens/AssetsOverviewScreen.tsx")).toContain('title="资产"');
  });

  it("keeps four lucide line icons and uses the saved accent without a selection fill", () => {
    const dock = source("src/ui/components/FlowTabBar.tsx");
    expect(dock).toContain('import { Layers, ReceiptText, Sparkles, Wallet } from "lucide-react-native"');
    expect(dock).not.toContain("PiggyBank");
    expect(dock).not.toContain("Robot");
    expect(dock).not.toContain("capsule");
    expect(dock).toContain("color={active ? theme.onPrimary : chatSurface.muted}");
    expect(dock).toContain("strokeWidth={active ? 2.5 : 2}");
    expect(dock).toContain('accessibilityState={{ selected: active }}');
    expect(dock).toContain("size={24}");
    expect(dock).toContain('fontWeight: active ? "700" : "400"');
    expect(dock).toContain("backgroundColor: theme.chrome ?? chatSurface.white");
  });

  it("shares one equal-height currency card and a seven-color high contrast palette", () => {
    const marks = [
      ["CNY", "#C93B2B", "¥", "人民币"],
      ["HKD", "#2563EB", "港", "港币"],
      ["USD", "#15803D", "$", "美元"],
      ["EUR", "#4338CA", "€", "欧元"],
      ["GBP", "#7E22CE", "£", "英镑"],
      ["SGD", "#0E7490", "S$", "新币"],
      ["JPY", "#B45309", "円", "日元"],
    ] as const;
    for (const [code, bg, glyph, zh] of marks) {
      expect(currencyMarkOf(code)).toEqual({ bg, ink: "#FFFFFF", glyph, zh });
    }
    expect(currencyMarkOf("XYZ")).toMatchObject({ bg: "#334155", ink: "#FFFFFF", glyph: "X", zh: "其他" });
    const assets = source("src/ui/screens/AssetsOverviewScreen.tsx");
    expect(assets).toContain("currencyMarkOf");
    expect(assets).toContain("minHeight: 58");
    expect(assets).toContain("borderRadius: 14");
    expect(assets).toContain("styles.currencyCard");
    expect(assets).toContain("split={split}");
    expect(assets).not.toContain("fxCard");
    expect(assets).not.toContain("splitRow");
    expect(assets).toContain("props.split ? native");
    expect(assets).not.toContain("占比");
  });

  it("keeps the launcher mark inside the 56 percent safe circle on a full-bleed background", () => {
    const foreground = pathData(source("android/app/src/main/res/drawable/ic_liuqi_fg.xml")).flatMap(pathPoints);
    expect(foreground.length).toBeGreaterThan(8);
    for (const point of foreground) {
      expect(point.x).toBeGreaterThanOrEqual(27);
      expect(point.x).toBeLessThanOrEqual(81);
      expect(point.y).toBeGreaterThanOrEqual(27);
      expect(point.y).toBeLessThanOrEqual(81);
    }
    const background = pathData(source("android/app/src/main/res/drawable/ic_liuqi_bg.xml"));
    expect(background.some((data) => /[aA]/.test(data.replace(/^[mM]/, "")))).toBe(false);
    const sheet = background.flatMap(pathPoints);
    expect(sheet.some((point) => point.x === 0 && point.y === 0)).toBe(true);
    expect(sheet.some((point) => point.x === 108)).toBe(true);
    expect(sheet.some((point) => point.y === 108)).toBe(true);
  });

  it("formats a live reply and follows an expanded bubble with the asset rate period", () => {
    const bubble = source("src/ui/components/AiBubble.tsx");
    expect(bubble).toContain("parseReplyBlocks");
    expect(bubble).toContain("<ReplyBlocks");
    expect(bubble).toContain("onLayoutExpand?");
    expect(bubble).toContain("live ? parseReplyBlocks(props.text)");
    expect(bubble).toContain("marginTop: 8");
    expect(bubble).toContain("fontSize: 14.5");
    const home = source("src/ui/screens/AiHomeScreen.tsx");
    expect(home).toContain("awayFromTail.current = false");
    expect(home).toContain("requestAnimationFrame(() => requestAnimationFrame(() => stickRef.current()))");
    expect(home).toContain("onLayoutExpand={followExpand}");
    expect(home).toContain("onLayoutExpand={index === messages.length - 1 ? followExpand : undefined}");
    expect(home).toContain("messages.length, tailId, live.length, liveThinking.length, pending");
    const thread = source("src/composition/chatThread.ts");
    expect(thread).toContain("liveRates");
    expect(thread).toContain("const today = financeDay(deps.now(), workspace.type)");
    expect(thread).toContain('accrualPeriod: today.slice(0, 7)');
  });

  it("keeps the review fixes for the mark, shares, bubble, touch targets, and dock", () => {
    const icon = source("android/app/src/main/res/drawable/ic_liuqi_fg.xml");
    const mid = pathData(icon).find((data) => data.startsWith("M53.5,49h12a4.5"));
    expect(mid).toBeDefined();
    const move = /^M(-?\d*\.?\d+),(-?\d*\.?\d+)h(-?\d*\.?\d+)a(-?\d*\.?\d+)/.exec(mid ?? "");
    const visualLeft = Number(move?.[1] ?? "NaN") - Number(move?.[4] ?? "NaN");
    expect(visualLeft).toBeGreaterThanOrEqual(49);
    expect(visualLeft).toBeGreaterThan(45);
    expect(icon).toContain("#FF99F6E4");
    expect(icon).toContain("#FF2DD4BF");
    expect(icon).toContain("<gradient");
    const assets = source("src/ui/screens/AssetsOverviewScreen.tsx");
    expect(assets).not.toContain("Math.round");
    expect(assets).not.toContain("row.percent");
    expect(assets).toContain("formatNumberOnly(props.nativeMinor, props.currency, props.hidden)");
    const bubble = source("src/ui/components/AiBubble.tsx");
    const rich = bubble.slice(bubble.indexOf("function RichLine"), bubble.indexOf("function ListBlock"));
    expect(rich).not.toContain("flex: 1");
    expect(rich).toContain("props.inRow ? styles.flexFill : null");
    const reply = bubble.slice(bubble.indexOf("export function ReplyBlocks"));
    const heading = reply.slice(reply.indexOf('block.kind === "heading"'), reply.indexOf('block.kind === "ul"'));
    const callout = reply.slice(reply.indexOf('block.kind === "callout"'), reply.indexOf("return <View key={`d-"));
    expect(heading).toContain("<RichLine");
    expect(callout).toContain("<RichLine");
    expect(bubble).toContain("useEffect");
    const personal = source("src/ui/screens/FinanceHubPersonalScreen.tsx");
    expect(personal).toContain("minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET");
    expect(personal).toContain('minHeight: MIN_TOUCH_TARGET, justifyContent: "center"');
    expect(personal).toContain('hidden ? "**%"');
    expect(personal).toContain('hidden ? "0%"');
    expect(source("src/ui/components/FlowTabBar.tsx")).toContain("borderTopWidth");
    expect(source("src/ui/screens/LedgerCalendarScreen.tsx")).toContain("marginVertical: 8");
  });
});
