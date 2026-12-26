import { expect, it, vi } from "vitest";
import { createReceiptPicker } from "../src/adapters/media/receiptPicker";
import { readFileSync } from "node:fs";
vi.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: "test", base64: "x" }, { uri: "broken" }] }),
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: async () => ({ canceled: false, assets: [{ base64: "x" }] }),
}));
it("fails incomplete selections explicitly", async () => {
  await expect(createReceiptPicker().pickPhotos()).rejects.toThrow();
  await expect(createReceiptPicker().takePhoto()).rejects.toThrow();
});
it("uses units and tabular digits", () => {
  for (const file of ["components/PdfPageSelectSheet", "screens/AiConfirmInvoiceScreen"]) {
    expect(readFileSync("src/ui/" + file + ".tsx", "utf8")).toContain("tabularNums");
  }
  expect(readFileSync("src/adapters/ai/openAiGateway.ts", "utf8")).toContain("JPY");
});

it("does not offer an expired historical action", async () => {
  const { storedTurns } = await import("../src/composition/chatThread");
  const old = "识别出 1 张草稿。请点卡片或顶部「待确认」入账。";
  expect(storedTurns([{ role: "assistant", text: old }], () => "t")[0]?.text).not.toContain("请点卡片");
});

it("offers reverse transfer for scanned receipts and labels original money in batch", () => {
  const batch = readFileSync("src/ui/screens/AiBatchConfirmSheet.tsx", "utf8");
  expect(batch).toContain("otherWorkspaces()");
  expect(batch).toContain("formatDisplayMoney");
  expect(batch).toContain("privacyHidden()");
  expect(batch).toContain("onOpenCard");
});

it("does not pin success instructions below the composer across books", () => {
  const hook = readFileSync("src/ui/screens/useHomeAttach.ts", "utf8");
  expect(hook).not.toMatch(/setStatus\(result.message\);\s*if \(result.openCardId/);
});

it("only shows zoom for available images", () => {
  const screen = readFileSync("src/ui/screens/AiConfirmInvoiceScreen.tsx", "utf8");
  expect(screen).toContain("{ready.imageUri && <Pressable");
  expect(screen).toContain("未展示原件");
});

it("keeps the camera optional for devices without camera hardware", () => {
  const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
  expect(manifest).toMatch(/<uses-feature android:name="android.hardware.camera" android:required="false"/);
});
