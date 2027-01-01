import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { REASON, domainError, err, type ActorContext, type AiGatewayPort, type AppLogger, type FlowclaimBill, type LogFields, type SecretStorePort } from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { exportFlowclaim } from "../src/adapters/backup/flowclaimArchive";
import { decodeText, unpackZip } from "../src/adapters/backup/zipArchive";
import { writeXlsx } from "../src/adapters/export/xlsxWriter";
import type { BiometricPort } from "../src/adapters/security/biometricLock";
import type { ShareAndPickPort } from "../src/adapters/sharing/deviceShare";
import { joinPath } from "../src/adapters/storage/pathJoin";
import type { FileSystemPort } from "../src/adapters/storage/fileSystemPort";
import type { SqlExecutor } from "../src/adapters/sqlite/sqlDriver";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { createAppController, type AppController } from "../src/composition/appController";
import { createChatWorkspaceStore } from "../src/state/chatWorkspaceStore";
import { fontFamilyFor, moneyFontFamily } from "../src/ui/tokens/tokens";
import { nodeFileSystem } from "./nodeFileSystem";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-10T08:00:00.000Z";
const PDF = new TextEncoder().encode("%PDF-1.4\nFLOWBOOK-PDF-MARKER\n");
const PERSONAL = "个人机密午餐";
const COMPANY = "公司午餐";
const gateway: AiGatewayPort = {
  async streamChat() { return err(domainError(REASON.gatewayFailed, "离线")); },
  async extractVision() { return err(domainError(REASON.gatewayFailed, "离线")); },
  async testModelConnection() { return err(domainError(REASON.gatewayFailed, "network")); },
};
interface Live { store: SqliteLedgerStore; db: SqlExecutor }
interface SharedFile { filename: string; mimeType: string; bytes: Uint8Array }
interface Env {
  readonly dir: string;
  readonly fs: FileSystemPort;
  readonly filesRoot: string;
  readonly dbPath: string;
  readonly actor: ActorContext;
  readonly controller: AppController;
  readonly events: { event: string; fields?: LogFields }[];
  readonly live: Live;
  readonly shared: SharedFile[];
  readonly queue: Uint8Array[];
  readonly bio: { available: boolean; pass: boolean; wait?: () => Promise<boolean> };
}
const opened: Env[] = [];

function mustOk<T extends { ok: boolean }>(value: T): asserts value is T & { ok: true } {
  if (!value.ok) {
    throw new Error("message" in value && typeof value.message === "string" ? value.message : "失败");
  }
}

function count(env: Env): number {
  const row = env.live.db.getFirstSync("SELECT COUNT(*) AS n FROM journal_entries");
  const value = typeof row === "object" && row !== null && "n" in row ? row.n : null;
  if (typeof value === "number" || typeof value === "bigint") {
    return Number(value);
  }
  throw new Error("分录计数失败");
}

function openEnv(): Env {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-4c-"));
  const dbPath = path.join(dir, "ledger.db");
  const filesRoot = path.join(dir, "files");
  const fs = nodeFileSystem();
  const db = openNodeSqlExecutor(dbPath);
  const live: Live = { store: openSqliteLedgerStore(db), db };
  const actor: ActorContext = { userId: "owner-1", role: "owner", authorizedWorkspaceIds: [] };
  const events: Env["events"] = [];
  const shared: SharedFile[] = [];
  const queue: Uint8Array[] = [];
  const bio: Env["bio"] = { available: true, pass: true };
  const secrets: SecretStorePort = { async getSecret() { return null; }, async setSecret() { return undefined; }, async deleteSecret() { return undefined; } };
  let seq = 0;
  const logger: AppLogger & { exportMergedLogs(id: string): Promise<string> } = {
    info: (event, _requestId, _module, fields) => { events.push({ event, ...(fields === undefined ? {} : { fields }) }); },
    warn: (event, _requestId, _module, fields) => { events.push({ event, ...(fields === undefined ? {} : { fields }) }); },
    error: (event, _requestId, _module, fields) => { events.push({ event, ...(fields === undefined ? {} : { fields }) }); },
    async exportMergedLogs(id: string) { return `request_id=${id}`; },
  };
  const biometric: BiometricPort = {
    async isAvailable() { return bio.available; },
    async authenticate() { return bio.wait ? bio.wait() : bio.pass; },
  };
  const share: ShareAndPickPort = {
    async shareBytes(filename, mimeType, bytes) { shared.push({ filename, mimeType, bytes }); },
    async pickFileBytes() { return queue.shift() ?? null; },
  };
  const controller = createAppController({
    store: live.store, logger, gateway: null, fx: null, chat: createChatWorkspaceStore(), actor,
    now: () => NOW, requestId: () => `req_${++seq}`, entryId: () => `id_${++seq}`,
    device: {
      fs, db, dbPath, filesRoot, secrets, openGateway: () => gateway, biometric, share,
      openAt: (target) => {
        const nextDb = openNodeSqlExecutor(target);
        try {
          const store = openSqliteLedgerStore(nextDb);
          if (target === dbPath) {
            live.store = store;
            live.db = nextDb;
          }
          return { store, db: nextDb, close: () => store.close() };
        } catch (error) {
          nextDb.closeSync();
          throw error;
        }
      },
    },
  });
  const env = { dir, fs, filesRoot, dbPath, actor, controller, events, live, shared, queue, bio };
  opened.push(env);
  return env;
}

function textOf(bytes: Uint8Array): string {
  const unpacked = unpackZip(bytes);
  if (!unpacked.ok) {
    throw new Error(unpacked.error.message);
  }
  return Object.entries(unpacked.value).filter(([name]) => name.endsWith(".xml") || name.endsWith(".json")).map(([, value]) => decodeText(value)).join("\n");
}

afterEach(() => {
  for (const env of opened) {
    env.live.store.close();
    rmSync(env.dir, { recursive: true, force: true });
  }
  opened.length = 0;
});

describe("phase 4c native export", () => {
  it("packs only the company book into a four-sheet workbook and original pdf", () => {
    const env = openEnv();
    const started = env.controller.completeColdStart({ personalName: "个人账本", baseCurrency: "CNY", companyName: "光束公司", presetCodes: ["wechat-balance"] });
    mustOk(started);
    if (started.companyId === null) {
      throw new Error("公司账本没有创建");
    }
    expect(env.controller.postManual({ amountMinor: 500, description: PERSONAL, txDate: "2026-12-10" }).posted).toBe(true);
    const personalEntry = env.live.db.getFirstSync("SELECT id FROM journal_entries WHERE description = ?", PERSONAL);
    const personalId = typeof personalEntry === "object" && personalEntry !== null && "id" in personalEntry ? String(personalEntry.id) : "";
    env.live.db.runSync("INSERT INTO attachments (id, entry_id, workspace_id, rel_path, doc_type, verified) VALUES ('att-p', ?, ?, 'personal/note.pdf', 'receipt', 0)", personalId, started.personalId);
    env.fs.writeBytes(joinPath(env.filesRoot, "personal/note.pdf"), PDF);
    env.fs.writeBytes(joinPath(env.filesRoot, "sessions.json"), new TextEncoder().encode("{\"sessions\":[]}"));
    env.fs.writeBytes(joinPath(env.filesRoot, "logs/secret.txt"), new TextEncoder().encode("secret"));
    env.fs.writeBytes(joinPath(env.filesRoot, "secrets.json"), new TextEncoder().encode("{\"apiKey\":\"fixture-not-a-secret\"}"));
    const denied = env.controller.exportAccountantPack();
    expect(denied.ok).toBe(false);
    mustOk(env.controller.requestSwitch(started.companyId));
    expect(env.controller.confirmSwitch().ok).toBe(true);
    const granted = [...env.actor.authorizedWorkspaceIds];
    (env.actor.authorizedWorkspaceIds as string[]).splice(0, granted.length);
    expect(env.controller.exportAccountantPack().ok).toBe(false);
    for (const id of granted) {
      (env.actor.authorizedWorkspaceIds as string[]).push(id);
    }
    mustOk(env.controller.createAccountFromPicker({ name: "公司现金", last4: "", currency: "CNY", groupKind: "liquid", openingBalanceText: "0.00", includeInNetWorth: true, presetCode: null }));
    mustOk(env.controller.createAccountFromPicker({ name: "客户应收", last4: "", currency: "CNY", groupKind: "receivable", openingBalanceText: "88.00", includeInNetWorth: true, presetCode: null }));
    expect(env.controller.postManual({ amountMinor: 1234, description: COMPANY, txDate: "2026-12-10" }).posted).toBe(true);
    const companyEntry = env.live.db.getFirstSync("SELECT id FROM journal_entries WHERE description = ?", COMPANY);
    const companyId = typeof companyEntry === "object" && companyEntry !== null && "id" in companyEntry ? String(companyEntry.id) : "";
    env.live.db.runSync("INSERT INTO projects (id, workspace_id, name, archived_at) VALUES ('proj-1', ?, '门店', NULL)", started.companyId);
    env.live.db.runSync("UPDATE journal_entries SET project_id = 'proj-1', source = 'personal_advance' WHERE id = ?", companyId);
    env.live.db.runSync("INSERT INTO attachments (id, entry_id, workspace_id, rel_path, doc_type, verified) VALUES ('att-c', ?, ?, 'company/invoice.pdf', 'receipt', 0)", companyId, started.companyId);
    env.fs.writeBytes(joinPath(env.filesRoot, "company/invoice.pdf"), PDF);
    expect(env.controller.postManual({ amountMinor: 567, description: "上月专属", txDate: "2026-11-10" }).posted).toBe(true);
    env.live.db.runSync("INSERT INTO attachments (id, entry_id, workspace_id, rel_path, doc_type, verified) SELECT 'att-old', id, workspace_id, 'company/old.pdf', 'receipt', 0 FROM journal_entries WHERE description = '上月专属'");
    env.fs.writeBytes(joinPath(env.filesRoot, "company/old.pdf"), PDF);
    env.live.db.runSync("INSERT INTO workspaces (id, type, name, base_currency, created_at) VALUES ('other-company', 'company', '第二公司', 'CNY', '2026-11-01')");
    env.live.db.runSync("INSERT INTO attachments (id, entry_id, workspace_id, rel_path, doc_type, verified) VALUES ('other-ref', ?, 'other-company', 'other/company.pdf', 'receipt', 0)", companyId);
    env.fs.writeBytes(joinPath(env.filesRoot, "other/company.pdf"), PDF);
    const old = env.controller.exportAccountantPack("2026-11");
    mustOk(old);
    const oldZip = unpackZip(old.bytes);
    mustOk(oldZip);
    expect(Object.keys(oldZip.value).sort()).toEqual(["company/old.pdf", "ledger-2026-11.xlsx", "manifest.json"]);
    const packed = env.controller.exportAccountantPack();
    mustOk(packed);
    expect(packed.filename).toBe("FlowBook-Accountant-光束公司-2026-12.zip");
    expect([...packed.bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(packed.entries).toBe(3);
    const unpacked = unpackZip(packed.bytes);
    mustOk(unpacked);
    const names = Object.keys(unpacked.value);
    expect(names).toEqual(expect.arrayContaining(["ledger-2026-12.xlsx", "manifest.json", "company/invoice.pdf"]));
    expect(names.some((name) => name.includes("sessions.json") || name.includes("logs/") || name.includes("secrets") || name.includes("personal/"))).toBe(false);
    expect(unpacked.value["company/invoice.pdf"]).toEqual(PDF);
    expect(packed.bytes.includes(PDF[0] ?? 0)).toBe(true);
    const marker = new TextEncoder().encode("FLOWBOOK-PDF-MARKER");
    expect(packed.bytes.join(",").includes(marker.join(","))).toBe(true);
    const sheet = textOf(unpacked.value["ledger-2026-12.xlsx"] ?? new Uint8Array());
    for (const title of ["流水明细", "应收应付", "项目毛利", "报销清单"]) {
      expect(sheet).toContain(title);
    }
    expect(sheet).toContain("CNY 12.34");
    expect(sheet).toContain("CNY 88.00");
    expect(sheet).toContain("公私垫付");
    expect(sheet).toContain("门店");
    expect(sheet).not.toContain(PERSONAL);
    const currentManifest = JSON.parse(decodeText(unpacked.value["manifest.json"] ?? new Uint8Array()));
    expect(currentManifest.referencedAttachments).toEqual(["company/invoice.pdf"]);
    expect(names).not.toContain("company/old.pdf");
    expect(names).not.toContain("other/company.pdf");
    env.live.db.runSync("UPDATE attachments SET rel_path = 'company/invoice.pdf' WHERE id = 'other-ref'");
    expect(env.controller.exportAccountantPack("2026-12").ok).toBe(false);
    env.live.db.runSync("UPDATE attachments SET rel_path = 'other/company.pdf' WHERE id = 'other-ref'");
    expect(sheet).not.toContain("上月专属");
    env.live.db.runSync("UPDATE attachments SET rel_path = 'manifest.json' WHERE id = 'att-c'");
    expect(env.controller.exportAccountantPack("2026-12").ok).toBe(false);
    env.live.db.runSync("UPDATE attachments SET rel_path = 'company/invoice.pdf' WHERE id = 'att-c'");
    const manifest = textOf(packed.bytes);
    expect(manifest).toContain("accountant_pack");
    expect(manifest).not.toContain(PERSONAL);
    const logged = env.events.find((item) => item.event === "backup_exported" && item.fields?.kind === "accountant_pack");
    expect(logged?.fields?.entries).toBe(3);
    expect(JSON.stringify(logged)).not.toContain("12.34");
    expect(JSON.stringify(logged)).not.toContain(COMPANY);
  });

  it("keeps the existing lock when a biometric check temporarily fails",async()=>{
    const env = openEnv();
    mustOk(await env.controller.setBiometricEnabled(true));
    env.controller.relockBiometric();
    Object.defineProperty(env.bio, "available", { get(){ throw new Error("temporary"); }, configurable:true });
    const status = await env.controller.readBiometricStatus();
    expect(status.ok && !status.locked).toBe(false);
    expect((await env.controller.unlockBiometric()).ok).toBe(false);
    Object.defineProperty(env.bio,"available",{value:true});
    expect(await env.controller.readBiometricStatus()).toMatchObject({locked:true});
    mustOk(await env.controller.unlockBiometric());
  });

  it("discards a successful authentication delivered after re-lock",async()=>{
    const env = openEnv();
    mustOk(await env.controller.setBiometricEnabled(true));
    env.controller.relockBiometric();
    let complete!: (result:boolean)=>void;
    const pending = new Promise<boolean>(resolve => { complete=resolve; });
    env.bio.wait = () => pending;
    const request = env.controller.unlockBiometric();
    env.controller.relockBiometric();
    complete(true);
    expect((await request).ok).toBe(false);
    expect(await env.controller.readBiometricStatus()).toMatchObject({locked:true});
  });

  it("persists the biometric switch and refuses to lock a device without hardware", async () => {
    const env = openEnv();
    mustOk(env.controller.completeColdStart({ personalName: "个人账本", baseCurrency: "CNY", companyName: null, presetCodes: [] }));
    env.bio.available = false;
    const refused = await env.controller.setBiometricEnabled(true);
    expect(refused.ok).toBe(false);
    let status = await env.controller.readBiometricStatus();
    mustOk(status);
    expect(status.enabled).toBe(false);
    expect(status.locked).toBe(false);
    env.bio.available = true;
    env.bio.pass = false;
    expect((await env.controller.setBiometricEnabled(true)).ok).toBe(false);
    env.bio.pass = true;
    mustOk(await env.controller.setBiometricEnabled(true));
    env.controller.relockBiometric();
    status = await env.controller.readBiometricStatus();
    mustOk(status);
    expect(status.locked).toBe(true);
    env.bio.pass = false;
    expect((await env.controller.unlockBiometric()).ok).toBe(false);
    status = await env.controller.readBiometricStatus();
    mustOk(status);
    expect(status.locked).toBe(true);
    env.bio.pass = true;
    mustOk(await env.controller.unlockBiometric());
    status = await env.controller.readBiometricStatus();
    mustOk(status);
    expect(status.locked).toBe(false);
    mustOk(await env.controller.setBiometricEnabled(false));
    const prefs = env.fs.readBytes(joinPath(env.filesRoot, "preferences.json"));
    expect(new TextDecoder().decode(prefs ?? new Uint8Array())).toContain("\"biometricLock\":false");
    const saved = env.events.filter((item) => item.event === "settings_saved").map((item) => item.fields?.biometric_lock);
    expect(saved).toEqual([true, false]);
  });

  it("shares an ics file and imports a picked csv, xlsx, flowbook, and flowclaim", async () => {
    const env = openEnv();
    const started = env.controller.completeColdStart({ personalName: "个人账本", baseCurrency: "CNY", companyName: "光束公司", presetCodes: ["wechat-balance"] });
    mustOk(started);
    if (started.companyId === null) {
      throw new Error("公司账本没有创建");
    }
    expect((await env.controller.shareCalendarFile(1)).ok).toBe(false);
    expect(env.shared).toHaveLength(0);
    expect(env.controller.exportCalendarRange(1, "gemini_prompt")).toMatchObject({ text: "", itemCount: 0 });
    const ws = env.controller.currentWorkspace()!;
    await env.controller.saveReminder({workspaceId:ws.id, title:"会员续费", date:"2026-12-28", time:"09:35"});
    expect(env.controller.exportCalendarRange(1,"gemini_prompt")).toMatchObject({text:expect.stringContaining("09:35")});
    mustOk(await env.controller.shareCalendarFile(1));
    expect(new TextDecoder().decode(env.shared[0]?.bytes ?? new Uint8Array())).toContain("DTSTART:20261228T093500");
    expect(env.shared[0]?.filename).toBe("flowbook-1m.ics");
    expect(new TextDecoder().decode(env.shared[0]?.bytes ?? new Uint8Array())).toContain("BEGIN:VCALENDAR");
    const funding = env.controller.accountChoices().find((item) => item.name === "微信零钱")?.id ?? "";
    const header = "交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号";
    env.queue.push(new TextEncoder().encode(`${header}\n2026-12-10 10:00:00,商户消费,商户哨兵,午餐,支出,20.00,支付成功,WX100`));
    const csv = await env.controller.pickBillFile();
    mustOk(csv);
    const csvPreview = env.controller.previewImport({ csvText: csv.csvText ?? "", fundingAccountId: funding });
    mustOk(csvPreview);
    expect(csvPreview.added).toBe(1);
    env.queue.push(writeXlsx([{ name: "账单", rows: [header.split(","), ["2026-12-10 11:00:00", "商户消费", "商户哨兵", "晚餐", "支出", "8.00", "支付成功", "WX101"]] }]));
    const xlsx = await env.controller.pickBillFile();
    mustOk(xlsx);
    const xlsxPreview = env.controller.previewImport({ fundingAccountId: funding, ...(xlsx.xlsxBytes === null ? {} : { xlsxBytes: xlsx.xlsxBytes }) });
    mustOk(xlsxPreview);
    expect(xlsxPreview.added).toBe(1);
    const before = count(env);
    const backup = env.controller.exportBackup();
    mustOk(backup);
    expect(env.controller.postManual({ amountMinor: 100, description: "临时", txDate: "2026-12-10" }).posted).toBe(true);
    env.queue.push(backup.bytes);
    mustOk(await env.controller.restoreBackupFromFile());
    expect(count(env)).toBe(before);
    mustOk(env.controller.requestSwitch(started.companyId));
    expect(env.controller.confirmSwitch().ok).toBe(true);
    const cash = env.controller.createAccountFromPicker({ name: "公司现金", last4: "", currency: "CNY", groupKind: "liquid", openingBalanceText: "0", includeInNetWorth: true, presetCode: null });
    mustOk(cash);
    const spend = env.controller.accountChoices().find((item) => item.name === "日常支出")?.id ?? "";
    const bill: FlowclaimBill = { id: "claim-1", txDate: "2026-12-10", description: "报销哨兵", amountMinor: 100, currency: "CNY", debitAccountId: spend, creditAccountId: cash.accountId, attachmentRelPaths: [] };
    const claim = exportFlowclaim({ fs: env.fs, filesRoot: env.filesRoot, bills: [bill], nowIso: NOW, requestId: "req-claim", logger: env.controller ? { info() { return undefined; }, warn() { return undefined; }, error() { return undefined; } } : gateway as never });
    mustOk(claim);
    env.queue.push(claim.value);
    mustOk(await env.controller.importClaimFromFile());
    const entries = env.live.store.listEntries(env.actor, started.companyId);
    mustOk(entries);
    expect(entries.value.some((entry) => entry.approvalStatus === "pending" && entry.source === "flowclaim")).toBe(true);
    mustOk(await env.controller.shareLogFile());
    expect(env.shared.at(-1)?.filename).toBe("flowbook-logs.txt");
    expect(new TextDecoder().decode(env.shared.at(-1)?.bytes ?? new Uint8Array())).toContain("request_id=");
  });

  it("keeps an enabled biometric lock when font and privacy are saved", async () => {
    const env = openEnv();
    mustOk(env.controller.completeColdStart({ personalName: "个人账本", baseCurrency: "CNY", companyName: null, presetCodes: [] }));
    mustOk(await env.controller.setBiometricEnabled(true));
    mustOk(await env.controller.savePreferenceStatus({ fontPreference: "noto_sans_sc", privacyHidden: true }));
    const status = await env.controller.readBiometricStatus();
    mustOk(status);
    expect(status.enabled).toBe(true);
  });

  it("exports a null-source reimbursement link with account and debit-credit columns", () => {
    const env = openEnv();
    const started = env.controller.completeColdStart({ personalName: "个人账本", baseCurrency: "CNY", companyName: "光束公司", presetCodes: [] });
    mustOk(started);
    if (started.companyId === null) {
      throw new Error("公司账本没有创建");
    }
    mustOk(env.controller.requestSwitch(started.companyId));
    expect(env.controller.confirmSwitch().ok).toBe(true);
    const cash = env.controller.createAccountFromPicker({ name: "公司现金", last4: "", currency: "CNY", groupKind: "liquid", openingBalanceText: "0.00", includeInNetWorth: true, presetCode: null });
    mustOk(cash);
    env.live.db.runSync(
      "INSERT INTO journal_entries (id, workspace_id, entry_kind, tx_date, accrual_period, description, source, approval_status, created_by, created_at, updated_at) VALUES ('link-null', ?, 'reimbursement_link', '2026-12-10', '2026-12', '空来源报销', NULL, 'posted', 'owner-1', ?, ?)",
      started.companyId,
      NOW,
      NOW,
    );
    env.live.db.runSync(
      "INSERT INTO journal_lines (id, entry_id, account_id, direction, amount_minor, currency, exchange_rate_e6, base_amount_minor) VALUES ('line-d', 'link-null', ?, 'debit', 100, 'CNY', 1000000, 100)",
      cash.accountId,
    );
    env.live.db.runSync(
      "INSERT INTO journal_lines (id, entry_id, account_id, direction, amount_minor, currency, exchange_rate_e6, base_amount_minor) VALUES ('line-c', 'link-null', ?, 'credit', 100, 'CNY', 1000000, 100)",
      cash.accountId,
    );
    const packed = env.controller.exportAccountantPack();
    mustOk(packed);
    const unpacked = unpackZip(packed.bytes);
    mustOk(unpacked);
    const sheet = textOf(unpacked.value["ledger-2026-12.xlsx"] ?? new Uint8Array());
    expect(sheet).toContain("流水明细");
    expect(sheet).toContain(">账户<");
    expect(sheet).toContain(">借/贷<");
    expect(sheet).toContain(">借<");
    expect(sheet).toContain(">贷<");
    expect(sheet).toContain("公司现金");
  });

  it("names only the open Inter faces", () => {
    const source = readFileSync(path.join(import.meta.dirname, "../src/ui/tokens/tokens.ts"), "utf8");
    expect(fontFamilyFor("system_inter")).toBe("Inter");
    expect(moneyFontFamily()).toBe("Inter-Bold");
    expect(fontFamilyFor("noto_sans_sc")).toBeUndefined();
    for (const banned of ["PingFang", "苹方", "San Francisco", "MiSans", "SF Pro"]) {
      expect(source.includes(banned)).toBe(false);
    }
  });
});
