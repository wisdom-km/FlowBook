# Phase 2B 执行计划：账单导入、瘦身备份与滚动日志

## 口径

本切片只做四件事。

1. 微信 / 支付宝账单的确定性解析与导入。解析、指纹、内部转账和分类在 `packages/core/src/domain/billImport.ts`。`previewBillImport` 不写库。`commitBillImport` 先要 `request_id`，再调用 `SnapshotPort.createSnapshot("before-import")`。快照失败立刻返回 `snapshot_failed`，不写分录。已有指纹（本批和库内）跳过。成交行经 `postJournalEntry` 写入，带上 `source` 与 `importFingerprint`。成功只记 `bill_import_done` 的 `added`、`transfer`、`skipped`。失败只记 `bill_import_failed` 的 `cause`。
2. `.flowbook` / `.flowclaim`。魔数、清单和路径校验在 `packages/core/src/domain/archiveContract.ts`。ZIP 读写在 `apps/mobile/src/adapters/backup/`，用 `fflate`。导出前执行 `PRAGMA wal_checkpoint(TRUNCATE)`，再用 `VACUUM INTO` 做一致性副本。只打包数据库、存在的 `preferences.json`，以及 `attachments` 表引用的票据。不打包 `sessions.json`、`logs/`、`.env` 或密钥文件。图片超过 512 KB 时只压缩包内副本。PDF 原字节进入压缩包。恢复先看前 4 字节，再校验清单和临时库的 `migrate()`。替换前写 `before-restore-YYYYMMDD-HHmmss-SSS.db`，只留最近 5 份。替换抛错就从这份快照回写。`.flowclaim` 导入写入公司账本 `approval_status = pending`。
3. `files/preferences.json` 与 `files/chats/sessions.json` 用写 `.tmp` 再改名的串行队列。会话保留最近 30 个、每个最近 60 轮。损坏 JSON 改名为 `.bad`，返回默认值，并记 `sidecar_json_unreadable`。
4. `RollingFileLogger` 实现 `AppLogger`。每行经过 `LogLine.format`。按 UTC 日期写入 `files/logs/flowbook-YYYY-MM-DD.log`。只留今天和昨天。单日超过 524,288 字节时保留最近 262,144 字节内的完整行。`exportMergedLogs` 成功时记 `log_export_done`。

金额解析只走字符串整数。不用 `parseFloat`，也不把浮点数乘 100。`DraftEntry` 增加可选的 `importFingerprint` 和 `approvalStatus`。不传时仍是 `posted` 和空指纹。

不做 AI HTTP、SecureStore、生物识别、PDF 渲染、`apps/mobile/src/ui`，也不跑 `expo prebuild`。不合并 PR。

## 新增依赖评估

| 依赖 | 用途 | 许可证 | 体积 | 替代方案 |
| --- | --- | --- | --- | --- |
| `fflate@0.8.4`（`apps/mobile` 的 `^0.8.4`，锁文件解析为 0.8.4） | 纯 JS ZIP：`.flowbook` / `.flowclaim` 打包解包，以及 XLSX 的 OpenXML 解包。`zipSync` / `unzipSync` / `strToU8` / `strFromU8`。零子依赖，Node 与 RN 都能用 | MIT（`node_modules/.pnpm/fflate@0.8.4/node_modules/fflate/package.json` 的 `license`） | 未压缩 836,063 字节 | SheetJS / `xlsx` 又重又有非 MIT 风险，不引入。原生 C++ 压缩库不引入。手写 ZIP 比这个零依赖库更长，不采用。`packages/core` 不引用 `fflate` |

本切片不解码图片，也没有内置 JPEG 编码器。超过 512 KB 的图片只把包内字节交给注入的 `ImageCompressor`。ADR 0004 的长边 1600px / JPEG 82 由调用方的压缩器实现。测试用替身把包内图片换成短字节，并核对磁盘上的原图没有变化。

`pnpm audit` 未跑。

## 实测

- 环境：Windows，Node v24.13.0，pnpm 10.33.2，Vitest 5.1.2。未跑真机，未跑 `expo prebuild`，未跑 `pnpm audit`。
- 新增测试：`ac13-bill-import.test.ts` 3，`ac13-xlsx-sqlite-import.test.ts` 2，`ac17-backup-sidecar.test.ts` 3，`ac16-rolling-logs.test.ts` 3。合计 4 个文件、11 个用例，0 skip。
- `packages/core`：22 files / 68 tests。`apps/mobile`：8 files / 21 tests。合计 30 files / 89 tests，0 skip。
- `pnpm install --frozen-lockfile` 与 `.\scripts\check.ps1` 的退出码以本次提交前最后一次实跑为准，写在 `AGENTS.md` 命令表。密钥扫描通过。
- 导入日志夹具不含商户名、金额文本和交易单号。滚动日志夹具注入 `apiKey`、`amount`、`balance`、`merchant`、`cardLast4`、`prompt`、`reasoning`，落盘和导出文本都不含这些值。
- `.flowclaim` 非 CNY 单据本切片拒绝入账，避免在没有锁定汇率时把外币写成人民币。

## 不做

- AI HTTP 与流式 SSE
- `expo-secure-store`、生物识别、PDF 原生渲染
- `apps/mobile/src/ui` 与 `android/` 原生工程
- 自行合并 PR
