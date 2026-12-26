import { readFileSync } from "node:fs";
import path from "node:path";
import type { AppController } from "../src/composition/appController";
import { err, ok, domainError } from "@flowbook/core";
import { describe, expect, it } from "vitest";
import { openEnv, boot, switchTo, photo, visionJson, confirmLikeScreen, netWorth, seedCompanyCash, assertPrivate, MERCHANT, CONTEXT_CHANGED, SCAN_BUSY } from "./phase14ScanFixture";
describe("phase 14.1 scan ownership", () => {
  it("posts a finished scan only while the original book is still current", async () => {
    const env = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() { return ok({ rawText: visionJson() }); },
    });
    const { personalId, companyId } = boot(env.controller);
    seedCompanyCash(env.controller, companyId, personalId);
    const before = await netWorth(env.controller);
    const result = await env.controller.scanReceiptPhotos([photo()]);
    expect(result.ok && "cardIds" in result && result.cardIds.length === 1).toBe(true);
    if (!result.ok || !("cardIds" in result)) {
      return;
    }
    const cardId = result.cardIds[0] ?? "";
    const posted = confirmLikeScreen(env.controller, cardId);
    expect(posted.posted).toBe(true);
    expect(await netWorth(env.controller)).toBe(before - 3850);
    switchTo(env.controller, companyId);
    expect(await netWorth(env.controller)).toBe(0);
    assertPrivate(env, "");
  });

  it("does not post a scan into the book that became current while vision was in flight", async () => {
    const box: { controller?: AppController } = {};
    const env = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() {
        const controller = box.controller;
        if (controller === undefined) {
          throw new Error("controller missing");
        }
        const company = controller.otherWorkspaces().find((item) => item.type === "company");
        if (company === undefined) {
          throw new Error("company missing");
        }
        switchTo(controller, company.id);
        return ok({ rawText: visionJson() });
      },
    });
    box.controller = env.controller;
    const { personalId, companyId } = boot(env.controller);
    seedCompanyCash(env.controller, companyId, personalId);
    const result = await env.controller.scanReceiptPhotos([photo()]);
    const before = await netWorth(env.controller);
    if (!result.ok || !("cardIds" in result) || result.cardIds.length === 0) {
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain(CONTEXT_CHANGED);
      }
      expect(before).toBe(0);
      expect(env.lines.join("\n")).toContain("context_changed");
      assertPrivate(env, "");
      return;
    }
    const posted = confirmLikeScreen(env.controller, result.cardIds[0] ?? "");
    const after = await netWorth(env.controller);
    expect({ posted: posted.posted, reason: posted.reasonCode, net: after }).toEqual({
      posted: false,
      reason: "workspace_mismatch",
      net: before,
    });
    expect(env.lines.join("\n")).not.toContain(MERCHANT);
  });

  it("does not post a finished personal draft after the user switches books", async () => {
    const env = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() { return ok({ rawText: visionJson() }); },
    });
    const { personalId, companyId } = boot(env.controller);
    seedCompanyCash(env.controller, companyId, personalId);
    const result = await env.controller.scanReceiptPhotos([photo()]);
    expect(result.ok && "cardIds" in result && result.cardIds.length === 1).toBe(true);
    if (!result.ok || !("cardIds" in result)) {
      return;
    }
    switchTo(env.controller, companyId);
    const before = await netWorth(env.controller);
    const posted = confirmLikeScreen(env.controller, result.cardIds[0] ?? "");
    const after = await netWorth(env.controller);
    expect({ posted: posted.posted, reason: posted.reasonCode, net: after }).toEqual({
      posted: false,
      reason: "workspace_mismatch",
      net: before,
    });
    switchTo(env.controller, personalId);
    expect(env.controller.pendingCount()).toBe(1);
    const postedHome = confirmLikeScreen(env.controller, result.cardIds[0] ?? "");
    expect(postedHome.posted).toBe(true);
    switchTo(env.controller, companyId);
    expect(await netWorth(env.controller)).toBe(0);
    expect(env.lines.join("\n")).toContain("workspace_mismatch");
    assertPrivate(env, "");
  });

  it("does not append a scan to a chat selected while vision was in flight", async () => {
    const box: { controller?: AppController } = {};
    let createdId = "";
    const env = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() {
        const controller = box.controller;
        if (controller === undefined) {
          throw new Error("controller missing");
        }
        const created = await controller.createChatSession();
        if (!("id" in created)) {
          throw new Error("session was not created");
        }
        createdId = created.id;
        const selected = await controller.selectChatSession(created.id);
        if (!("turns" in selected)) {
          throw new Error(selected.message);
        }
        return ok({ rawText: visionJson() });
      },
    });
    box.controller = env.controller;
    boot(env.controller);
    const result = await env.controller.scanReceiptPhotos([photo()]);
    const workspaceId = env.controller.currentWorkspace()?.id ?? "";
    const chatFile = path.join(env.dir, "files", "chats", `chat-sessions-${workspaceId}.json`);
    const raw = readFileSync(chatFile, "utf8");
    const parsed = JSON.parse(raw) as { sessions: { id: string; turns: { text: string }[] }[] };
    const session = parsed.sessions.find((item) => item.id === createdId);
    const texts = session?.turns.map((turn) => turn.text).join("\n") ?? "";
    expect({
      leaked: texts.includes("待确认"),
      cards: env.controller.messages().some((message) => message.cards.length > 0),
      ok: result.ok,
    }).toEqual({ leaked: false, cards: false, ok: false });
    if (!result.ok) {
      expect(result.message).toContain(CONTEXT_CHANGED);
    }
    expect(env.lines.join("\n")).toContain("context_changed");
    assertPrivate(env, raw);
  });

  it("rejects a second scan while the first vision call is still running", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const env = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() {
        calls.push("vision");
        await gate;
        return ok({ rawText: visionJson() });
      },
    });
    boot(env.controller);
    const first = env.controller.scanReceiptPhotos([photo()]);
    const second = env.controller.scanReceiptPhotos([photo()]);
    try {
      const raced = await Promise.race([
        second.then((result) => ({ kind: "done" as const, result })),
        new Promise<{ kind: "timeout" }>((resolve) => {
          setTimeout(() => resolve({ kind: "timeout" }), 200);
        }),
      ]);
      expect(raced.kind).toBe("done");
      if (raced.kind === "done") {
        expect(raced.result.ok).toBe(false);
        if (!raced.result.ok) {
          expect(raced.result.message).toContain(SCAN_BUSY);
        }
      }
      expect(calls).toEqual(["vision"]);
      expect(env.lines.join("\n")).toContain("scan_busy");
    } finally {
      release();
      await first;
    }
    assertPrivate(env, "");
  });

  it("posts a transferred receipt on the company book after the scan stamped the personal book", async () => {
    const env = openEnv({
      async streamChat() { return err(domainError("gateway_failed", "unused")); },
      async testModelConnection() { return err(domainError("gateway_failed", "unused")); },
      async extractVision() { return ok({ rawText: visionJson("company") }); },
    });
    const { personalId, companyId } = boot(env.controller);
    seedCompanyCash(env.controller, companyId, personalId);
    const result = await env.controller.scanReceiptPhotos([photo()]);
    expect(result.ok && "cardIds" in result && result.cardIds.length === 1).toBe(true);
    if (!result.ok || !("cardIds" in result)) {
      return;
    }
    const cardId = result.cardIds[0] ?? "";
    const moved = env.controller.transferCardToWorkspace(cardId, "company");
    expect(moved.ok).toBe(true);
    switchTo(env.controller, companyId);
    const posted = confirmLikeScreen(env.controller, cardId);
    expect({ posted: posted.posted, reason: posted.reasonCode }).toEqual({ posted: true, reason: null });
    expect(await netWorth(env.controller)).toBe(-3850);
    switchTo(env.controller, personalId);
    expect(await netWorth(env.controller)).toBe(0);
    assertPrivate(env, "");
  });
});

