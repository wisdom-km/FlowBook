# Phase 2A 执行计划：银行卡预设与 SQLite WAL

## 口径

本切片只做三件事：内置银行卡与账户预设、手机端 SQLite WAL 前向迁移、`SqliteLedgerStore` 在真实 SQLite 上的契约测试。

预设库在 `packages/core/src/domain/bankPresets.ts`。它不访问数据库。账户名称、尾号和币种可以不来自预设。

SQLite 只出现在 `apps/mobile/src/adapters/sqlite/`。`packages/core` 不引用 `expo-sqlite` 或 `node:sqlite`。测试驱动在 `apps/mobile/tests/nodeSqlExecutor.ts`，用 Node 24 内置的 `node:sqlite`，不进入运行时代码，也不新增第二套数据库依赖。

打开数据库时先执行 `PRAGMA journal_mode = WAL` 和 `PRAGMA foreign_keys = ON`。`PRAGMA user_version` 记录版本。V1 建齐 `ARCHITECTURE.md` 第 9.2 节的表和高频索引。V2 只增加分录行方向索引，以及 `audit_logs` 的禁止更新、禁止删除触发器。升级不删除已有行。

`SqliteLedgerStore` 实现 `LedgerStore`。读和目录写入都经过 `authorizeWorkspace`。会计读取个人工作区会被拒绝。`runInTransaction` 使用真实的 `BEGIN` / `COMMIT` / `ROLLBACK`：用例返回 `err(...)` 或抛错时，已写入的分录和核销一起回滚。

不做微信或支付宝账单导入，不做 `.flowbook` / `.flowclaim` 备份，不做 2 天滚动日志，不改 `apps/mobile/src/ui`，不发 AI 网络请求，不跑 `expo prebuild`。

## 新增依赖评估

| 依赖 | 用途 | 许可证 | 体积 | 替代方案 |
| --- | --- | --- | --- | --- |
| `expo-sqlite@58.0.20`（`~58.0.20`，与 Expo SDK 58 的 `bundledNativeModules.json` 一致） | 手机端同步 SQLite：`execSync`、`runSync`、`getAllSync`、`getFirstSync`、`withTransactionSync`、`closeSync` | MIT（`apps/mobile/node_modules/expo-sqlite/package.json` 的 `license`） | 安装后未压缩 31,448,223 字节。其中 `vendor/` 20,709,531 字节，是随包带来的 SQLite 源码 | 不引入 `better-sqlite3` 或其他数据库库。契约测试用 Node 24 内置 `node:sqlite`，零新增 npm 包。`op-sqlite` / `wa-sqlite` 不在 `RULES.md` 第 4 节白名单 |

`expoSqlDriver.ts` 只是把 `expo-sqlite` 的同步 API 收成 `SqlExecutor`。本切片的 Vitest 不加载它，避免在 Node 里拉起 Expo 原生模块。

## 实测

- 环境：Windows，Node v24.13.0，pnpm 10.33.2，Vitest 5.1.2。未跑真机，未跑 `expo prebuild`。
- `apps/mobile` 单独：`pnpm --filter FlowBook exec vitest run` 退出码 0（5 files，13 tests，0 skip）。文件库 `PRAGMA journal_mode` 为 `wal`，`foreign_keys` 为 1。Vitest 配置为 `vitest.config.mts`，这次输出没有 CJS/ESM configLoader 警告。
- `pnpm install --frozen-lockfile` 退出码 0。`.\scripts\check.ps1` 退出码 0：typecheck、`packages/core` 21 files / 65 tests、`apps/mobile` 5 files / 13 tests，合计 26 files / 78 tests，0 skip，密钥扫描通过。
- 审查修复：同账本目录与订阅规则改为 `ON CONFLICT(id) DO UPDATE`，不改 `workspace_id`。跨账本 id、跨账本账户和跨账本分类在写入前拒绝。`updateEntry` / `updateAccount` 的条件包含 `workspace_id`。Wise 预设名称是 `Wise`，别名是 `TransferWise` 与 `Wise Account`。
- 适配器不新记日志事件。入账、冲销、封账和设置仍由核心用例记 `entry_saved`、`entry_voided`、`period_locked`、`settings_saved`。适配器没有 `request_id`，也不记录金额、卡号或商户名。

## 不做

- AC-13 账单导入
- AC-16 滚动文件日志
- AC-17 备份与快照恢复
- 界面、AI HTTP、Android 原生工程改动
- 自行合并 PR
