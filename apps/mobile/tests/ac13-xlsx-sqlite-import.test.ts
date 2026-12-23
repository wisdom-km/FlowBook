import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import {
  commitBillImport,
  ok,
  type ActorContext,
  type CommandContext,
} from "@flowbook/core";
import { LogLine, type AppLogger, type LogFields } from "@flowbook/core";
import { afterEach, describe, expect, it } from "vitest";
import { XlsxBillReader } from "../src/adapters/import/xlsxBillReader";
import type { AccountDraft } from "../src/adapters/sqlite/sqliteCatalog";
import { openSqliteLedgerStore, type SqliteLedgerStore } from "../src/adapters/sqlite/sqliteLedgerStore";
import { openNodeSqlExecutor } from "./nodeSqlExecutor";

const NOW = "2026-12-24T00:00:00.000Z";
const opened: Array<{ store: SqliteLedgerStore; dir: string }> = [];

function logger(): AppLogger {
  const write = (level: "INFO" | "WARN" | "ERROR") =>
    (event: string, requestId: string, module: string, fields?: LogFields): void => {
      LogLine.format({ timestamp: NOW, level, event, requestId, module, fields });
    };
  return { info: write("INFO"), warn: write("WARN"), error: write("ERROR") };
}

function draft(id: string, workspaceId: string): AccountDraft {
  return {
    id,
    workspaceId,
    groupKind: "liquid",
    name: id,
    currency: "CNY",
    includeInNetWorth: id === "wallet",
    openingBalanceMinor: 0,
    openingRateE6: 1_000_000,
    billingDay: null,
    dueDay: null,
    archivedAt: null,
    subtype: "wallet",
    bankPresetCode: null,
    cardLast4: null,
    creditLimitMinor: null,
  };
}

function openBook(): { store: SqliteLedgerStore; actor: ActorContext; ctx: CommandContext; dir: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "flowbook-xlsx-"));
  const store = openSqliteLedgerStore(openNodeSqlExecutor(path.join(dir, "ledger.db")));
  opened.push({ store, dir });
  const actor: ActorContext = { userId: "user-1", role: "owner", authorizedWorkspaceIds: ["ws-p"] };
  const ctx: CommandContext = { actor, requestId: "req-xlsx", logger: logger(), nowIso: NOW };
  if (!store.createWorkspace(actor, {
    id: "ws-p",
    type: "personal",
    name: "个人",
    baseCurrency: "CNY",
    themeKey: null,
    defaultAccountId: null,
    createdAt: NOW,
    archivedAt: null,
  }).ok) {
    throw new Error("工作区创建失败。");
  }
  for (const id of ["wallet", "spend", "income", "move"]) {
    if (!store.createAccount(actor, draft(id, "ws-p")).ok) {
      throw new Error("账户创建失败。");
    }
  }
  return { store, actor, ctx, dir };
}

function sheet(rows: readonly (readonly string[])[]): Uint8Array {
  const shared: string[] = [];
  const indexOf = (text: string): number => {
    const found = shared.indexOf(text);
    if (found >= 0) {
      return found;
    }
    shared.push(text);
    return shared.length - 1;
  };
  const body = rows.map((row, rowIndex) => {
    const cells = row.map((text, column) => {
      const ref = `${String.fromCharCode(65 + column)}${rowIndex + 1}`;
      return `<c r="${ref}" t="s"><v>${indexOf(text)}</v></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  return zipSync({
    "xl/sharedStrings.xml": strToU8(`<sst>${shared.map((text) => `<si><t>${text}</t></si>`).join("")}</sst>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${body}</sheetData></worksheet>`),
  });
}

describe("AC-13 xlsx sqlite import", () => {
  afterEach(() => {
    for (const item of opened.splice(0)) {
      item.store.close();
      rmSync(item.dir, { recursive: true, force: true });
    }
  });

  it("reads shared strings and inline cells", () => {
    const bytes = zipSync({
      "xl/sharedStrings.xml": strToU8("<sst><si><t>交易时间</t></si></sst>"),
      "xl/worksheets/sheet1.xml": strToU8(
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>金额</t></is></c><c r="B1"><v>7</v></c></row></sheetData></worksheet>',
      ),
    });
    expect(new XlsxBillReader().readRows(bytes)).toEqual([["交易时间", "7", "金额"]]);
  });

  it("imports a real xlsx once, skips the duplicate, and keeps transfers off the expense account", () => {
    const { store, actor, ctx, dir } = openBook();
    const snap = path.join(dir, "before-import.db");
    const bytes = sheet([
      ["微信支付账单"],
      ["交易时间", "交易类型", "交易对方", "商品", "收/支", "金额(元)", "当前状态", "交易单号"],
      ["2026-12-24 10:00:00", "商户消费", "测试店", "午饭", "支出", "10.00", "支付成功", "WX1"],
      ["2026-12-24 11:00:00", "零钱提现", "零钱", "提现", "不计收支", "20.00", "支付成功", "WX2"],
    ]);
    const rows = new XlsxBillReader().readRows(bytes);
    const commit = (requestId: string) => commitBillImport(store, { ...ctx, requestId }, {
      rows,
      accounts: {
        workspaceId: "ws-p",
        fundingAccountId: "wallet",
        expenseAccountId: "spend",
        incomeAccountId: "income",
        transferAccountId: "move",
      },
      snapshots: {
        createSnapshot: () => {
          writeFileSync(snap, Uint8Array.from([1, 2, 3]));
          return ok("snap");
        },
      },
    });
    const first = commit("req-xlsx-1");
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.value).toMatchObject({ added: 1, transfer: 1, skipped: 0 });
    expect(existsSync(snap)).toBe(true);
    expect(readFileSync(snap)).toEqual(Buffer.from([1, 2, 3]));
    const entries = store.listEntries(actor, "ws-p");
    expect(entries.ok && entries.value).toHaveLength(2);
    if (!entries.ok) {
      return;
    }
    const transfer = entries.value.find((entry) => entry.importFingerprint === "wechat:WX2");
    expect(transfer?.entryKind).toBe("transfer");
    const expense = entries.value
      .filter((entry) => entry.entryKind === "standard")
      .flatMap((entry) => {
        const lines = store.listEntryLines(actor, entry.id);
        return lines.ok ? lines.value : [];
      })
      .filter((line) => line.accountId === "spend" && line.direction === "debit")
      .reduce((sum, line) => sum + line.amountMinor, 0);
    expect(expense).toBe(1000);
    const second = commit("req-xlsx-2");
    expect(second.ok && second.value.added === 0 && second.value.transfer === 0 && second.value.skipped === 2).toBe(true);
    const again = store.listEntries(actor, "ws-p");
    expect(again.ok && again.value).toHaveLength(2);
  });
});
