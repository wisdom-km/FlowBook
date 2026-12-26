import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function source(rel: string): string {
  return readFileSync(path.join(HERE, "..", rel), "utf8");
}

describe("phase 13 send scroll and quarter bar", () => {
  it("shows the quarter title without opening the range sheet", () => {
    const personal = source("src/ui/screens/FinanceHubPersonalScreen.tsx");
    const mid = personal.slice(personal.indexOf("styles.periodMid"));
    const quarter = mid.slice(mid.indexOf('current.mode === "quarter"'), mid.indexOf(") : ("));
    expect(quarter.startsWith('current.mode === "quarter"')).toBe(true);
    expect(quarter).not.toContain("setPicking(true)");
    expect(quarter).not.toContain("ChevronDown");
    expect(quarter).not.toContain("<Pressable");
    expect(mid).toContain('onPress={() => setPicking(true)}');
    expect(mid).toContain("<ChevronDown");
    expect(personal).toContain("shiftPersonalPeriod(current, -1)");
    expect(personal).toContain("shiftPersonalPeriod(current, 1)");
  });

  it("sticks to the measured tail after send, layout, and keyboard hide", () => {
    const home = source("src/ui/screens/AiHomeScreen.tsx");
    expect(home).toContain("const contentHeightRef = useRef(0)");
    expect(home).toContain("const layoutHeightRef = useRef(0)");
    expect(home).toContain("const IME_SETTLE_DELAYS_MS = [80, 240] as const");
    const stick = home.slice(home.indexOf("const stick ="), home.indexOf("const stickRef"));
    expect(stick).toContain("Math.max(0, contentHeightRef.current - layoutHeightRef.current)");
    const scrollToAt = stick.indexOf("scrollTo(");
    const elseAt = stick.indexOf("} else {");
    const endAt = stick.indexOf("scrollToEnd({ animated: false })");
    expect(scrollToAt).toBeGreaterThan(-1);
    expect(elseAt).toBeGreaterThan(scrollToAt);
    expect(endAt).toBeGreaterThan(elseAt);
    const sessionDep = home.indexOf("[workspaceId, firstMessageId]");
    const session = home.slice(home.lastIndexOf("useEffect(() => {", sessionDep), sessionDep);
    expect(session).toContain("awayFromTail.current = false");
    expect(session).toContain("contentHeightRef.current = 0");
    expect(session).toContain("clearSettleTimers()");
    const sizeAt = home.indexOf("onContentSizeChange=");
    const size = home.slice(sizeAt, home.indexOf("onLayout=", sizeAt));
    expect(size).toContain("contentHeightRef.current = height");
    expect(size).toContain("stickIfFollowing()");
    const layoutAt = home.indexOf("onLayout={(event)");
    const layout = home.slice(layoutAt, home.indexOf("onScrollBeginDrag", layoutAt));
    expect(layout).toContain("layoutHeightRef.current = event.nativeEvent.layout.height");
    expect(layout).toContain("stickIfFollowing()");
    expect(layout).not.toContain("keyboardOpenRef");
    const hideAt = home.indexOf('Keyboard.addListener("keyboardDidHide"');
    const hide = home.slice(hideAt, home.indexOf("show.remove()", hideAt));
    expect(hide).toContain("keyboardOpenRef.current = false");
    expect(hide).toContain("stickIfFollowing()");
    const settle = home.slice(home.indexOf("const scheduleTailSettle"), home.indexOf("const tailId"));
    expect(settle).toContain("IME_SETTLE_DELAYS_MS");
    expect(settle).toContain("clearSettleTimers()");
    const send = home.slice(home.indexOf("const send ="), home.indexOf("const liveBody"));
    expect(send).toContain("requestAnimationFrame(() => requestAnimationFrame(() => stickRef.current()))");
    expect(send).toContain("scheduleTailSettle()");
    const cleanup = home.slice(home.indexOf("mountedRef.current = false"), home.indexOf("const followExpand"));
    expect(cleanup).toContain("clearSettleTimers()");
    const clearer = home.slice(home.indexOf("const clearSettleTimers"), home.indexOf("const stickIfFollowing"));
    expect(clearer).toContain("clearTimeout(timer)");
    expect(clearer).toContain("settleTimersRef.current = []");
  });
});
