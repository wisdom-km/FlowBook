import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { ActorContext, AppLogger } from "@flowbook/core";
import type { AppControllerDeps } from "../src/composition/appControllerTypes";
import { createChatSelection, createChatSession, recordChatTurn } from "../src/composition/chatHistory";
import { readPdfModule } from "../src/adapters/pdf/pdfModuleLookup";
import { decideAttachBack, visibleAttachStatus } from "../src/ui/screens/attachBack";
import { nodeFileSystem } from "./nodeFileSystem";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dirs: string[] = [];

function logger(lines: string[]): AppLogger {
  const write = (level: string) => (event: string, requestId: string, module: string, fields?: object): void => {
    lines.push(JSON.stringify({ level, event, requestId, module, fields }));
  };
  return { info: write("info"), warn: write("warn"), error: write("error") };
}

afterEach(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  dirs.length = 0;
});

describe("phase 14.1 attach guards", () => {
  it("closes the pdf sheet before the tray and otherwise lets the shell handle back", () => {
    expect(decideAttachBack({ pdfOpen: true, trayOpen: true })).toBe("close-pdf");
    expect(decideAttachBack({ pdfOpen: true, trayOpen: false })).toBe("close-pdf");
    expect(decideAttachBack({ pdfOpen: false, trayOpen: true })).toBe("close-tray");
    expect(decideAttachBack({ pdfOpen: false, trayOpen: false })).toBe("passthrough");
    const hook = readFileSync(path.join(HERE, "..", "src", "ui", "screens", "useHomeAttach.ts"), "utf8");
    expect(hook).toContain("decideAttachBack");
    expect(hook).toContain("hardwareBackPress");
    expect(hook).toContain("noteAttachFault");
  });

  it("registers the pdf module on the legacy interop path", () => {
    const kotlin = readFileSync(path.join(HERE, "..", "android", "app", "src", "main", "java", "io", "github", "wisdomkm", "flowbook", "FlowPdfModule.kt"), "utf8");
    const pkg = readFileSync(path.join(HERE, "..", "android", "app", "src", "main", "java", "io", "github", "wisdomkm", "flowbook", "FlowPdfPackage.kt"), "utf8");
    const main = readFileSync(path.join(HERE, "..", "android", "app", "src", "main", "java", "io", "github", "wisdomkm", "flowbook", "MainApplication.kt"), "utf8");
    const adapter = readFileSync(path.join(HERE, "..", "src", "adapters", "pdf", "androidPdfAdapter.ts"), "utf8");
    expect(kotlin).not.toContain("TurboModule");
    expect(pkg).not.toContain("true");
    expect(main).not.toContain("ReactNativeFeatureFlags.override");
    expect(adapter).toContain("readPdfModule");
    const methods = {
      getPageCount: () => Promise.resolve(1),
      renderPageToJpegBase64: () => Promise.resolve("a"),
    };
    expect(readPdfModule(() => null)).toBe(null);
    expect(readPdfModule(() => undefined)).toBe(null);
    expect(readPdfModule(() => ({ getPageCount: methods.getPageCount }))).toBe(null);
    expect(readPdfModule(() => { throw new TypeError("missing"); })).toBe(null);
    expect(readPdfModule(() => methods)).toBe(methods);
  });

  it("drops the stale vision-not-configured line once a model is ready", () => {
    const sentence = "还没有配置识图模型，请先到「设置 → 识图模型」填写后再试。";
    const scan = readFileSync(path.join(HERE, "..", "src", "composition", "receiptScanOps.ts"), "utf8");
    const hook = readFileSync(path.join(HERE, "..", "src", "ui", "screens", "useHomeAttach.ts"), "utf8");
    expect(scan).toContain(sentence);
    expect(hook).toContain("visibleAttachStatus");
    expect(hook).toContain("aiAvailable");
    expect(visibleAttachStatus(sentence, true)).toBe(null);
    expect(visibleAttachStatus(sentence, false)).toBe(sentence);
    expect(visibleAttachStatus("这次识图没有完成。请再试一次。", true)).toBe("这次识图没有完成。请再试一次。");
    expect(visibleAttachStatus(null, true)).toBe(null);
  });

  it("keeps a pinned chat turn on the captured session", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "flowbook-p14-pin-"));
    dirs.push(dir);
    const lines: string[] = [];
    let seq = 0;
    const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
    const deps = {
      logger: logger(lines),
      requestId: () => `req_${++seq}`,
      entryId: () => `id_${++seq}`,
      now: () => "2026-12-26T08:00:00.000Z",
      store: {},
      gateway: null,
      fx: null,
      chat: {},
      actor,
      device: {
        fs: nodeFileSystem(),
        filesRoot: path.join(dir, "files"),
        db: {},
        dbPath: path.join(dir, "ledger.db"),
        secrets: { async getSecret() { return null; }, async setSecret() {}, async deleteSecret() {} },
        openGateway() { throw new Error("unused"); },
        openAt() { throw new Error("unused"); },
      },
    } as unknown as AppControllerDeps;
    const selection = createChatSelection();
    const log = { logger: deps.logger, requestId: "req_pin" };
    const filesRoot = deps.device?.filesRoot ?? "";
    const first = await createChatSession(deps.device!.fs, filesRoot, "ws-pin", "session-a", deps.now(), log, selection);
    const second = await createChatSession(deps.device!.fs, filesRoot, "ws-pin", "session-b", deps.now(), log, selection);
    expect(first.id).toBe("session-a");
    expect(second.id).toBe("session-b");
    expect(selection.get("ws-pin")).toBe("session-b");
    await recordChatTurn(deps, selection, "ws-pin", "assistant", "PINNED_TURN", { sessionId: "session-a" });
    await recordChatTurn(deps, selection, "ws-pin", "assistant", "MISSING_TURN", { sessionId: "session-missing" });
    expect(selection.get("ws-pin")).toBe("session-b");
    const raw = readFileSync(path.join(filesRoot, "chats", "chat-sessions-ws-pin.json"), "utf8");
    const parsed = JSON.parse(raw) as { sessions: { id: string; turns: { text: string }[] }[] };
    const textOf = (id: string) => parsed.sessions.find((item) => item.id === id)?.turns.map((turn) => turn.text).join("\n") ?? "";
    expect(textOf("session-a")).toContain("PINNED_TURN");
    expect(textOf("session-b")).not.toContain("PINNED_TURN");
    expect(raw).not.toContain("MISSING_TURN");
    expect(lines.join("\n")).not.toContain("PINNED_TURN");
  });
});
