# Phase 1A 执行计划：复式账本与 4 层资产

状态：代码在 `feat/phase-1a-core-ledger`。未合并。本计划只覆盖 AC-01 到 AC-10。订阅、日历导出和 `LedgerDigest`（AC-11 到 AC-15）不在本切片。

验收命令（仓库根目录）：`.\scripts\check.ps1`。退出码与测试数量以同一次提交里的 `AGENTS.md` 命令表为准。

## 范围

只改 `packages/core` 和本计划点名的文档。不建 SQLite，不改 `apps/mobile/src/ui`，不加 AI HTTP 客户端，不加 npm 依赖。

损益对方账户使用已有的四类账户，并把 `includeInNetWorth` 设为 false。这样支出减少净资产，又不会把对方账户算进 4 层资产。借出是资产搬家，不进消费支出。坏账记到不计入净资产的账户，才减少净资产。

## 文件

领域：`result.ts`、`money.ts`、`fixedPoint.ts`、`currency.ts`、`tax.ts`、`ledgerTypes.ts`、`doubleEntry.ts`、`accountBalance.ts`、`fxLock.ts`、`draftLine.ts`。

应用：`commandContext.ts`、`runCommand.ts`、`ports/ledgerStore.ts`、`postJournalEntry.ts`、`standardDraft.ts`，以及 `useCases/` 下的 `postEntry.ts`、`postReimbursementLink.ts`、`postLendingAndRefund.ts`、`reconcileBalance.ts`、`calculateAssets.ts`。对外类型和用例从 `src/index.ts` 导出。

测试：`tests/memoryLedgerStore.ts`、`tests/ledgerFixture.ts`，以及 `ac01` 到 `ac10` 与 `boundaries` 测试。内存仓库在事务失败或抛错时恢复快照。

## 接口

- `Result<T, DomainError>`：`ok` / `err`。业务拒绝是数据。`MoneyInputError` 只用于非整数、除零和超出安全整数。
- `convertMinor(amountMinor, rateE6, from, to)`：纯整数四舍五入（一半远离 0）。`inferExchangeRateE6` 用实扣/实到反算并返回 `Result`。
- `calculateTaxBreakdown` / `verifyInvoiceTotals`：税率是万分比。`net + tax !== gross` 返回 `invoice_totals_mismatch`。
- `LedgerStore.runInTransaction`。读路径调用 `authorizeWorkspace`：`accountant` 读 `personal` 工作区返回 `accountant_personal_forbidden`。
- 写入用例接收 `CommandContext`（`actor`、`requestId`、`logger`、`nowIso`）。空 `requestId` 不写日志。
- `postStandard` 支持同币种、拆单，以及跨币种实扣。`postTransfer` 锁定互转汇率。`voidEntry` 保留原分录并写反向分录。
- `postPersonalAdvance` / `postShareholderLoan` 在同一事务写两条互指 `linkedEntryId` 的分录。`settleLinks` 打包核销。
- `postLending` 的 `lending` / `borrowing` 不进收支。`postRepayment` 分批核销。`postBadDebt` 才减净资产。`postRefund` 挂 `parentEntryId`，扣净支出，不记收入。
- `reconcileBalance` 写 `entryKind = reconcile`。`correctOpeningBalance` 改期初。`updateValuationBalance` 只接受 `valuation`。
- `calculateAssets` 用调用方传入的实时汇率表做 4 层估值。`calculateHistoricalActivity` 只用已锁定的 `baseAmountMinor`。

## 日志

成功：`entry_saved`、`entry_voided`、`reconcile_done`、`settlement_done`、`period_locked`、`settings_saved`。拒绝：`entry_rejected`，字段只有 `entry_kind` 和 `reason_code`。不写金额、余额、商户名或卡号。
