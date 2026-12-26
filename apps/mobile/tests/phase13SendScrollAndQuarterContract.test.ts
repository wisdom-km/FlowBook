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
    expect(mid).toContain('onPress={() => setPicking(true)}');
    expect(mid).toContain("<ChevronDown");
  });

  it("sticks to the measured tail after send, layout, and keyboard hide", () => {
    const home = source("src/ui/screens/AiHomeScreen.tsx");
    expect(home).toContain("const contentHeightRef = useRef(0)");
    expect(home).toContain("const layoutHeightRef = useRef(0)");
    const stick = home.slice(home.indexOf("const stick ="), home.indexOf("const stickRef"));
    expect(stick).toContain("Math.max(0, contentHeightRef.current - layoutHeightRef.current)");
    expect(stick.indexOf("scrollTo(")).toBeLessThan(stick.indexOf("scrollToEnd({ animated: false })"));
    const layoutAt = home.indexOf("onLayout={(event)");
    const layout = home.slice(layoutAt, home.indexOf("onScrollBeginDrag", layoutAt));
    expect(layout).toContain("layoutHeightRef.current = event.nativeEvent.layout.height");
    expect(layout).not.toContain("keyboardOpenRef");
    const hideAt = home.indexOf('Keyboard.addListener("keyboardDidHide"');
    const hide = home.slice(hideAt, home.indexOf("show.remove()", hideAt));
    expect(hide).toContain("keyboardOpenRef.current = false");
    expect(hide).toContain("!awayFromTail.current && !userDraggingRef.current");
    expect(hide).toContain("stickRef.current()");
    const send = home.slice(home.indexOf("const send ="), home.indexOf("const liveBody"));
    expect(send).toContain("scheduleTailSettle()");
    const cleanup = home.slice(home.indexOf("return () => {\n      if (followTimer.current"), home.indexOf("const followExpand"));
    expect(cleanup).toContain("clearTimeout(timer)");
    expect(cleanup).toContain("settleTimersRef.current = []");
  });
});
