import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function source(rel: string): string {
  return readFileSync(path.join(HERE, "..", rel), "utf8");
}

describe("phase 12 ai bubble and date picker", () => {
  it("renders a short thought in a plain view and caps a long one", () => {
    const bubble = source("src/ui/components/AiBubble.tsx");
    expect(bubble).toContain("function normalizeThought");
    expect(bubble).toContain("function isLongThought");
    expect(bubble).toContain("flexGrow: 0");
    const thoughtAt = bubble.indexOf("const thoughtContent");
    const thought = bubble.slice(thoughtAt, bubble.indexOf("return (", thoughtAt));
    expect(thought).toContain("<View");
    expect(thought).not.toContain("<ScrollView");
    const branch = bubble.slice(bubble.indexOf("!isLongThought(cleanThinking)"));
    expect(branch.startsWith("!isLongThought(cleanThinking) ? (")).toBe(true);
    expect(branch.indexOf("thoughtContent")).toBeLessThan(branch.indexOf("<ScrollView"));
    expect(bubble).toContain("if (!live && openThinking)");
    expect(bubble).toContain("thoughtHeight.current = 0");
    const heading = bubble.slice(bubble.indexOf("heading: {"), bubble.indexOf("spacer:"));
    const marker = bubble.slice(bubble.indexOf("marker: {"), bubble.indexOf("callout: {"));
    expect(heading).toContain("fontVariant: tabularNums");
    expect(marker).toContain("fontVariant: tabularNums");
    expect(bubble).toContain("maxHeight: 150");
    const home = source("src/ui/screens/AiHomeScreen.tsx");
    expect(home).toContain("requestAnimationFrame(() => requestAnimationFrame(() => stickRef.current()))");
    expect(home).toContain("clearTimeout(followTimer.current)");
    expect(home).toContain(", 60)");
  });

  it("uses native wheels and one shared period capsule", () => {
    const wheel = source("src/ui/components/DateWheelColumn.tsx");
    expect(wheel).toContain("snapToInterval");
    expect(wheel).toContain("WHEEL_ROW_HEIGHT = 44");
    expect(wheel).toContain("tabularNums");
    expect(wheel).toContain("function indexOfOffset");
    expect(wheel).toContain("onContentSizeChange={(_w, height) => { if (height > 0 && !readyRef.current)");
    expect(wheel).toContain("localPickRef.current === props.value");
    const settle = wheel.slice(wheel.indexOf("const settle"), wheel.indexOf("const onEndDrag"));
    expect(settle).toContain("scrollTo({ y: index * WHEEL_ROW_HEIGHT, animated: true })");
    const sheet = source("src/ui/components/CustomRangeSheet.tsx");
    expect(sheet).not.toContain("SegmentedControl");
    for (const token of ["月份选择", "自定义时间", "近一月", "近三月", "近半年", "近一年", "DateWheelColumn", "quickRangeSelection", "RotateCcw", "<X ", "确定"]) {
      expect(sheet).toContain(token);
    }
    const personal = source("src/ui/screens/FinanceHubPersonalScreen.tsx");
    expect(personal).toContain("ChevronDown");
    expect(personal).toContain("onPress={() => setPicking(true)}");
    expect(personal).toContain("today={model.today}");
    expect(personal).toContain("periodDateRange(current)");
  });
});
