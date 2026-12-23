import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  commitBillImport,
  domainError,
  err,
  ok,
  parseAmountMinor,
  parseBillCsv,
  REASON,
  type SnapshotPort,
} from "../src";
import { account, actor, capture, must, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

const categories = [
  { id: "cat-food", name: "餐饮" },
  { id: "cat-pay", name: "工资" },
];
const overrides = [{ merchantKey: "星巴克", categoryId: "cat-memory" }];

function book(): {
  store: MemoryLedgerStore;
  ctx: ReturnType<typeof capture>["ctx"];
  lines: string[];
  workspaceId: string;
} {
  const ws = workspace("ws-p", "personal", "CNY");
  const who = actor("owner", [ws.id]);
  const store = new MemoryLedgerStore();
  store.seed({
    workspaces: [ws],
    accounts: ["wallet", "spend", "income", "move"].map((id) =>
      account({ id, workspaceId: ws.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: id === "wallet" }),
    ),
  });
  return { store, workspaceId: ws.id, ...capture(who, "req-import") };
}

function input(workspaceId: string, csvText: string, snapshots: SnapshotPort) {
  return {
    csvText,
    merchantOverrides: overrides,
    categories,
    accounts: {
      workspaceId,
      fundingAccountId: "wallet",
      expenseAccountId: "spend",
      incomeAccountId: "income",
      transferAccountId: "move",
    },
    snapshots,
  };
}

const saved = { createSnapshot: () => ok("snap-1") };

describe("AC-13 bill import", () => {
  it("parses amounts as integers without float scaling", () => {
    const source = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/domain/billImport.ts"),
      "utf8",
    );
    expect(source.includes("parseFloat")).toBe(false);
    expect(source.includes("* 100")).toBe(false);
    expect(source.includes("*100")).toBe(false);
    expect(parseAmountMinor("0.29")).toBe(29);
    expect(parseAmountMinor("¥1,234.56")).toBe(123456);
    expect(parseAmountMinor("1234.5")).toBe(123450);
    expect(parseAmountMinor("0.10") + parseAmountMinor("0.20")).toBe(30);
  });

  it("parses wechat and alipay csv, transfers, and merchant memory", () => {
    const wechat = [
      "微信支付账单明细",
      "交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号",
      "2026-12-24 10:00:00,商户消费,商户哨兵,午餐,支出,\"¥4,242.42\",支付成功,WX100",
      "2026-12-24 10:00:01,商户消费,商户哨兵,午餐,支出,\"¥4,242.42\",支付成功,WX100",
      "2026-12-24 11:00:00,零钱提现,零钱,提现,不计收支,100.00,支付成功,WX200",
      "2026-12-24 11:10:00,零钱充值,零钱,充值,不计收支,50.00,支付成功,WX201",
      "2026-12-24 11:20:00,信用卡还款,银行,还卡,支出,30.00,支付成功,WX202",
      "2026-12-24 11:30:00,转入零钱通,零钱通,转入零钱通,不计收支,20.00,支付成功,WX203",
      "2026-12-24 11:40:00,余额宝转出,余额宝,余额宝转出,收入,10.00,支付成功,WX204",
      "2026-12-24 12:00:00,商户消费,关闭店,未付,支出,9.00,交易关闭,WX300",
      "2026-12-24 12:10:00,商户消费,美团,外卖,支出,12.50,支付成功,WX400",
      "2026-12-24 12:20:00,商户消费,星巴克,咖啡,支出,16.00,支付成功,WX500",
    ].join("\r\n");
    const lines = parseBillCsv(wechat, { merchantOverrides: overrides, categories });
    const ready = lines.filter((line) => line.status === "ready");
    expect(lines.find((line) => line.fingerprint === "wechat:WX100")?.amountMinor).toBe(424242);
    expect(lines.filter((line) => line.skipCause === "duplicate")).toHaveLength(1);
    expect(lines.find((line) => line.fingerprint === "wechat:WX300")?.skipCause).toBe("not_settled");
    for (const id of ["WX200", "WX201", "WX202", "WX203", "WX204"]) {
      expect(ready.find((line) => line.fingerprint === `wechat:${id}`)?.entryKind).toBe("transfer");
    }
    expect(ready.find((line) => line.fingerprint === "wechat:WX400")?.categoryId).toBe("cat-food");
    expect(ready.find((line) => line.fingerprint === "wechat:WX500")?.categoryId).toBe("cat-memory");
    expect(ready.find((line) => line.fingerprint === "wechat:WX100")?.categoryId).toBeNull();
    const alipay = [
      "\uFEFF支付宝账单",
      "交易号,付款时间,交易对方,商品名称,金额（元）,收/支,交易状态,类型",
      "\"T900\",\"2026-12-24 09:00:00\",\"某某店\",\"拿铁,大杯\",\"¥1,234.56\",\"支出\",\"交易成功\",\"购物\"",
      "\"\",\"2026-12-24 09:30:00\",\"无名\",\"零头\",\"0.29\",\"支出\",\"交易成功\",\"其它\"",
      "\"T901\",\"2026-12-24 09:40:00\",\"退款人\",\"退货\",\"8.00\",\"收入\",\"已全额退款\",\"退款\"",
    ].join("\r\n");
    const ali = parseBillCsv(alipay, { categories });
    expect(ali.find((line) => line.fingerprint === "alipay:T900")).toMatchObject({
      amountMinor: 123456,
      title: "拿铁,大杯",
      categoryId: null,
    });
    expect(ali.find((line) => line.fingerprint === "alipay|2026-12-24|out|29|无名")?.amountMinor).toBe(29);
    expect(ali.find((line) => line.fingerprint === "alipay:T901")?.skipCause).toBe("not_settled");
    const salary = parseBillCsv(
      "交易订单号,交易创建时间,交易对方,商品名称,金额(元),收/支,交易状态,类型\nA1,2026/12/24 01:02:03,公司,薪酬,1.00,收入,交易成功,收入\n",
      { categories },
    );
    expect(salary[0]).toMatchObject({ fingerprint: "alipay:A1", txDate: "2026-12-24", categoryId: "cat-pay", direction: "in" });
  });

  it("writes posted rows, skips known fingerprints, and stops when the snapshot fails", () => {
    const opened = book();
    let duringSnapshot = -1;
    const snapshots: SnapshotPort = {
      createSnapshot(label) {
        expect(label).toBe("before-import");
        duringSnapshot = must(opened.store.listEntries(opened.ctx.actor, opened.workspaceId)).length;
        return ok("snap-1");
      },
    };
    const csvText = [
      "交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号",
      "2026-12-24 10:00:00,商户消费,商户哨兵,午餐,支出,\"¥4,242.42\",支付成功,WX100",
      "2026-12-24 10:00:01,商户消费,商户哨兵,午餐,支出,\"¥4,242.42\",支付成功,WX100",
      "2026-12-24 11:00:00,零钱提现,零钱,提现,不计收支,100.00,支付成功,WX200",
      "2026-12-24 12:10:00,商户消费,美团,外卖,支出,12.50,支付成功,WX400",
      "2026-12-24 12:00:00,商户消费,关闭店,未付,支出,9.00,失败,WX300",
    ].join("\n");
    const first = commitBillImport(opened.store, opened.ctx, input(opened.workspaceId, csvText, snapshots));
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(duringSnapshot).toBe(0);
    expect(first.value).toMatchObject({ added: 2, transfer: 1, skipped: 2 });
    const entries = must(opened.store.listEntries(opened.ctx.actor, opened.workspaceId));
    expect(entries).toHaveLength(3);
    expect(entries.find((entry) => entry.importFingerprint === "wechat:WX200")?.entryKind).toBe("transfer");
    expect(entries.find((entry) => entry.importFingerprint === "wechat:WX200")?.categoryKind).toBeNull();
    const spend = entries
      .filter((entry) => entry.entryKind === "standard")
      .flatMap((entry) => must(opened.store.listEntryLines(opened.ctx.actor, entry.id)))
      .filter((line) => line.accountId === "spend" && line.direction === "debit")
      .reduce((sum, line) => sum + line.amountMinor, 0);
    expect(spend).toBe(424242 + 1250);
    const second = commitBillImport(opened.store, opened.ctx, input(opened.workspaceId, csvText, saved));
    expect(second.ok && second.value.added === 0 && second.value.transfer === 0).toBe(true);
    expect(must(opened.store.listEntries(opened.ctx.actor, opened.workspaceId))).toHaveLength(3);
    const logged = opened.lines.join("\n");
    expect(logged).toContain("bill_import_done");
    expect(logged).not.toContain("商户哨兵");
    expect(logged).not.toContain("4242");
    expect(logged).not.toContain("WX100");

    const blocked = book();
    const failed = commitBillImport(blocked.store, blocked.ctx, input(blocked.workspaceId, csvText, {
      createSnapshot: () => err(domainError(REASON.notFound, "磁盘满")),
    }));
    expect(failed.ok).toBe(false);
    if (failed.ok) {
      return;
    }
    expect(failed.error.reasonCode).toBe(REASON.snapshotFailed);
    expect(must(blocked.store.listEntries(blocked.ctx.actor, blocked.workspaceId))).toHaveLength(0);
    const failureLog = blocked.lines.join("\n");
    expect(failureLog).toContain("bill_import_failed");
    expect(failureLog).toContain("snapshot_failed");
    expect(failureLog).not.toContain("商户哨兵");
    expect(failureLog).not.toContain("4242");

    const rolled = book();
    const rejected = commitBillImport(rolled.store, rolled.ctx, {
      ...input(rolled.workspaceId, csvText, saved),
      accounts: { ...input(rolled.workspaceId, csvText, saved).accounts, expenseAccountId: "missing" },
    });
    expect(rejected.ok).toBe(false);
    expect(must(rolled.store.listEntries(rolled.ctx.actor, rolled.workspaceId))).toHaveLength(0);
  });

  it("reads a wechat slash as an inbound top-up and an alipay 交易分类 column", () => {
    const topped = parseBillCsv(
      [
        "交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号",
        "2026-12-24 11:10:00,零钱充值,零钱,充值,/,50.00,支付成功,WXSLASH",
        "2026-12-24 11:30:00,转入零钱通,零钱通,转入零钱通,/,20.00,支付成功,WXMOVE",
      ].join("\n"),
    );
    expect(topped.find((line) => line.fingerprint === "wechat:WXSLASH")).toMatchObject({
      entryKind: "transfer",
      direction: "in",
    });
    expect(topped.find((line) => line.fingerprint === "wechat:WXMOVE")).toMatchObject({
      entryKind: "transfer",
      direction: "in",
    });
    const ali = parseBillCsv(
      [
        "交易号,付款时间,交易对方,商品名称,金额(元),收/支,交易状态,交易分类",
        "T1,2026-12-24 09:00:00,某某银行,转到卡,100.00,支出,交易成功,余额宝",
        "T2,2026-12-24 09:10:00,美团,外卖,12.50,支出,交易成功,餐饮",
      ].join("\n"),
      { categories },
    );
    expect(ali.find((line) => line.fingerprint === "alipay:T1")).toMatchObject({ entryKind: "transfer" });
    expect(ali.find((line) => line.fingerprint === "alipay:T2")).toMatchObject({
      entryKind: "standard",
      categoryId: "cat-food",
    });
  });

  it("rejects an accountant on a personal book before creating a snapshot", () => {
    const ws = workspace("ws-p", "personal", "CNY");
    const store = new MemoryLedgerStore();
    store.seed({ workspaces: [ws] });
    const captured = capture(actor("accountant", [ws.id]), "req-accountant");
    let snapshots = 0;
    const denied = commitBillImport(store, captured.ctx, input(ws.id, "交易时间,金额\n", {
      createSnapshot() {
        snapshots += 1;
        return ok("snap");
      },
    }));
    expect(snapshots).toBe(0);
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.error.reasonCode).toBe(REASON.accountantPersonalForbidden);
    }
  });
});
