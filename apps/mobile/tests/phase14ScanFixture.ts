import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { err, ok, domainError, type ActorContext, type AiGatewayPort, type AppLogger } from "@flowbook/core";
import { afterEach, expect } from "vitest";
import { createAppController, type AppController, type PostOutcome } from "../src/composition/appController";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";
import { openSqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";

const MERCHANT = "星巴克咖啡";
const PHOTO_URI = "content://phase14/receipt-race";
const PHOTO_B64 = "B64RACETOKEN";
const CONTEXT_CHANGED = "账本或对话已经换过";
const SCAN_BUSY = "上一张还在识别";

interface Env {
  readonly dir: string;
  readonly controller: AppController;
  readonly lines: string[];
  close(): void;
}

const opened: Env[] = [];

function logger(lines: string[]): AppLogger {
  const write = (level: string) => (event: string, requestId: string, module: string, fields?: object): void => {
    lines.push(JSON.stringify({ level, event, requestId, module, fields }));
  };
  return { info: write("info"), warn: write("warn"), error: write("error") };
}

function openEnv(gateway: AiGatewayPort, ports: Partial<Parameters<typeof createAppController>[0]> = {}): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-p14-race-"));
  const lines: string[] = [];
  let seq = 0;
  const db = openNodeSqlExecutor(path.join(dir, "ledger.db"));
  const store = openSqliteLedgerStore(db);
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const controller = createAppController({
    store,
    logger: logger(lines),
    gateway,
    fx: null,
    ...ports,
    chat: createChatWorkspaceStore(),
    actor,
    now: ports.now ?? (() => "2026-12-26T08:00:00.000Z"),
    requestId: () => `req_${++seq}`,
    entryId: () => `id_${++seq}`,
    device: {
      fs: nodeFileSystem(),
      db,
      dbPath: path.join(dir, "ledger.db"),
      filesRoot: path.join(dir, "files"),
      secrets: { async getSecret() { return null; }, async setSecret() {}, async deleteSecret() {} },
      openGateway: () => gateway,
      openAt: (target) => {
        const next = openNodeSqlExecutor(target);
        const reopened = openSqliteLedgerStore(next);
        return { store: reopened, db: next, close: () => reopened.close() };
      },
    },
  });
  const env: Env = { dir, controller, lines, close: () => store.close() };
  opened.push(env);
  return env;
}

function visionJson(suggestedWorkspaceType: "personal" | "company" = "personal"): string {
  return JSON.stringify({
    txDate: "2026-12-26",
    amountMinor: 3850,
    currency: "CNY",
    merchant: MERCHANT,
    categoryHint: "餐饮",
    suggestedWorkspaceType,
  });
}

function photo() {
  return { uri: PHOTO_URI, mimeType: "image/jpeg", base64: PHOTO_B64 };
}

function boot(controller: AppController): { readonly personalId: string; readonly companyId: string } {
  const started = controller.completeColdStart({
    personalName: "个人日常",
    baseCurrency: "CNY",
    companyName: "公司日常",
    presetCodes: ["wechat-balance"],
  });
  if (!started.ok || started.companyId === null) {
    throw new Error(started.ok ? "missing company book" : started.message);
  }
  return { personalId: started.personalId, companyId: started.companyId };
}

function switchTo(controller: AppController, id: string): void {
  const preview = controller.requestSwitch(id);
  if (!preview.ok) {
    throw new Error(preview.message);
  }
  const confirmed = controller.confirmSwitch();
  if (!confirmed.ok) {
    throw new Error(confirmed.message);
  }
}

function seedCompanyCash(controller: AppController, companyId: string, personalId: string): void {
  switchTo(controller, companyId);
  const made = controller.createAccountFromPicker({
    name: "公司现金",
    last4: "",
    currency: "CNY",
    groupKind: "liquid",
    openingBalanceText: "0",
    includeInNetWorth: true,
    presetCode: null,
  });
  if (!made.ok) {
    throw new Error(made.message);
  }
  switchTo(controller, personalId);
}

async function netWorth(controller: AppController): Promise<number> {
  const view = await controller.assets();
  if (!view.ok) {
    throw new Error(view.message);
  }
  return view.netWorthMinor;
}

function confirmLikeScreen(controller: AppController, cardId: string): PostOutcome {
  const suggestion = controller.suggestion(cardId);
  if (suggestion === null) {
    throw new Error("missing suggestion");
  }
  const choices = controller.accountChoices();
  const payment = choices.find((item) => item.includeInNetWorth && item.groupKind === "liquid")?.id ?? "";
  const category = choices.find((item) => !item.includeInNetWorth)?.id ?? "";
  if (payment.length === 0 || category.length === 0) {
    throw new Error("fixture accounts missing");
  }
  return controller.confirmInvoice({
    ...suggestion,
    paymentAccountId: payment,
    categoryAccountId: category,
    cardId,
  });
}

function assertPrivate(env: Env, extra: string): void {
  const joined = `${env.lines.join("\n")}\n${extra}`;
  for (const token of [PHOTO_B64, PHOTO_URI, MERCHANT, "3850"]) {
    expect(joined).not.toContain(token);
  }
}

afterEach(() => {
  for (const env of opened) {
    env.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

export { openEnv, boot, seedCompanyCash, switchTo, photo, visionJson, confirmLikeScreen, netWorth, assertPrivate, MERCHANT, CONTEXT_CHANGED, SCAN_BUSY };
