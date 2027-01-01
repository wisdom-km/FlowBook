# ARCHITECTURE — FlowBook

状态：v0.1.0 立项基线（2026-12-23）。本文是分层、数据、AI Harness 与日志的唯一真相源。

## 1. 设计目标（按优先级）

1. **财务精确与可追溯**：底层严谨复式记账 + 整数最小货币单位，历史汇率入账即锁，绝不出现借贷不平或静默篡改。
2. **公私绝对隔离**：以 `workspace_id` 为硬边界隔离个人账本与公司账本；V2 会计账号在数据层与接口层对老板个人账本绝对不可见。
3. **AI 只是工具，核心才是真相**：确定性统计、汇总、校核全在 `packages/core` 完成，AI 解析必进确认卡，半截输出绝不执行写动作。
4. **跨端复用与离线优先**：`packages/core` 为纯 TypeScript，Android 首发，后续零重写支撑 iOS 与 V2 PC Web 大屏对账。
5. **可诊断、可回滚**：任何跨边界失败带唯一 `request_id` 落盘脱敏日志；危险/批量操作前自动生成安全快照。

## 2. 部署与进程拓扑

- **V1（当前）**：单个 React Native（Expo Prebuild / Dev Client）移动进程，无自有服务器。本地持久化在 SQLite、`files/receipts/`、`files/thumbs/`、`files/chats/sessions.json`、`files/chats/chat-sessions-${workspaceId}.json`、`files/preferences.json`、`files/logs/` 与系统安全区 `expo-secure-store`。`sessions.json` 与 `chat-sessions-*.json` 都不进 `.flowbook`。
- **V2（预留）**：新增 `apps/web`（PC Web 财务大屏）与轻量云端代理网关（AI 代理 + 同步服务 + 多角色鉴权），通过替换 `SyncPort` / `AuthPort` / `AiGatewayPort` 适配器接入，业务核心零改动。

## 3. 分层与依赖规则

```mermaid
flowchart TD
  user[用户 / 老板 / V2会计]
  mobile[apps/mobile/src/ui]
  web[apps/web - V2预留]
  comp[apps/mobile/src/composition]
  core[packages/core: 纯TS复式核心]
  ports[packages/core/src/application/ports]
  ada[apps/mobile/src/adapters]

  user --> mobile
  user --> web
  mobile --> core
  web --> core
  core --> ports
  ada --> ports
  comp --> mobile
  comp --> ada
```

### 依赖允许矩阵

| 模块 | 允许依赖 | 严禁依赖 |
| --- | --- | --- |
| `packages/core` | 纯 TypeScript 标准库 | `react`、`react-native`、`expo-*`、`zustand`、`fetch`/`axios`、SQLite、`apps/*` |
| `apps/mobile/src/adapters` | `packages/core`、Expo / RN SDK、平台 IO | `apps/mobile/src/ui` |
| `apps/mobile/src/ui` | `packages/core`（仅普通 DTO / 用例接口）、RN UI、`zustand`、`lucide-react-native` | `expo-sqlite`、`expo-file-system`、`expo-secure-store`、原生 `fetch`、原始 SQL、`adapters/*` |
| `apps/mobile/src/state` | `@flowbook/core`、`zustand` | `ui/`、`adapters/`、`expo-*`、sqlite、`fetch` |
| `apps/mobile/src/composition` | adapters、state、`@flowbook/core`、ui 模型。`appGraph.ts` 只做装配 | UI 屏不得引用 adapters。控制器可以按 DTO 分支，但是全应用唯一同时引用 adapters、state 与 core 的根 |
| `apps/web`（V2 预留） | `packages/core`、Web UI | `apps/mobile/*` |

机器检查：`packages/core/tests/architecture.test.ts` 拒绝 `apps/mobile/src/adapters` 对 `apps/mobile/src/ui` 的 import/require（含相对路径解析到该目录），并拒绝 `apps/mobile/src/state` 引用 `ui/`、`adapters/`、`expo-*`、sqlite、`fetch` 或直接调用 `fetch`。同一测试拒绝 `apps/mobile/src/ui/` 下除 `tokens/` 以外的十六进制色值，以及 `fontWeight` 600。

## 4. 调研依据

- **Clean Architecture**（Robert C. Martin, 2012）：依赖严格指向内圈，`packages/core` 在无手机/无模拟器环境下秒级跑单测。
- **Local-First（Actual Budget 思路）**：本地 SQLite 保证毫秒响应与离线可用，操作留痕支持 V2 增量同步。
- **Double-Entry & Multi-Currency（Firefly III / Beancount 思路）**：交易锁汇、原币种为主本位币折算为辅、校准与退款显式建模。
- **AI Harness 实战（`loaf-ledger` v0.2.33–v0.2.57）**：L0 快通道、SSOT 预计算、静态 `system` + XML `user`、思考烧空单次重试、半截 JSON 防护、`.loaf` 魔数瘦身备份。

## 5. 跨边界数据（Seam）规则

- 用例输入输出均为普通数据对象（Plain DTO），失败通过 `Result<T, DomainError>` 返回错误码与人话映射键，不向 UI 抛业务异常。
- 票据附件在领域对象中只传 `rel_path`（如 `receipts/<uuid>.jpg`），严禁把整张图片字节塞进领域对象或状态树。
- 一次用户操作对应一次用例调用（如公私垫付联动在同一事务用例内完成双边分录）。

## 6. 目录结构

```text
D:\FlowBook
├─ packages/
│  └─ core/
│     ├─ src/domain/         # 复式分录、整数金额、币种锁汇、税额校核、公私联动、退款、校准、周期订阅、月历、PDF 选页、银行卡预设、账单解析、备份清单契约
│     ├─ src/application/    # ports/、use-cases/、digest/、assistant/（LedgerDigest、日历导出、ChatQuickReply、流式解析、排版、账单导入、runAssistantTurn、extractReceipts）
│     ├─ src/logging/        # AppLogger 接口、LogLine、LogSanitizer
│     └─ tests/              # 单测 + architecture.test.ts 机器门禁
├─ apps/
│  ├─ mobile/
│  │  ├─ src/adapters/sqlite/ # SqlExecutor、expo-sqlite、WAL 前向迁移、SqliteLedgerStore（Phase 2A）
│  │  ├─ src/adapters/import/ # 微信/支付宝 XLSX 工作表提取（标准 OpenXML，不引入 SheetJS）
│  │  ├─ src/adapters/export/ # 手写 OpenXML 多 Sheet .xlsx 与公司会计包（仍用 fflate，不引入 SheetJS）
│  │  ├─ src/adapters/backup/ # .flowbook / .flowclaim 魔数 ZIP、安全快照与恢复
│  │  ├─ src/adapters/security/ # BiometricPort：expo-local-authentication
│  │  ├─ src/adapters/sharing/ # ShareAndPickPort：系统分享与文件选择器
│  │  ├─ src/adapters/storage/ # preferences.json 与 sessions.json 的原子写
│  │  ├─ src/adapters/logging/ # 2 天 512 KB 脱敏滚动日志
│  │  ├─ src/adapters/ai/     # OpenAI 兼容双模型：SSE 流式与识图 JSON（Phase 3）
│  │  ├─ src/adapters/secrets/ # expo-secure-store 与双模型配置（Phase 3）
│  │  ├─ src/adapters/fx/     # 当日 fx_rates_cache，失败回退内置汇率（Phase 3）
│  │  ├─ src/state/          # zustand 跨页状态（按 workspace_id 隔离草稿、待确认卡、月历筛选与滚动状态机；只依赖 @flowbook/core 与 zustand）
│  │  ├─ src/ui/             # tokens/ 语义色与字阶；components/ 10 个共享组件加 ScreenNotice；screens/ 01–18 均已落地。除 tokens 外禁止散落十六进制和 fontWeight 600
│  │  └─ src/composition/    # appGraph 装配根。流水、纠偏、账务读模型、手动入账、账户校准、借贷核销、冷启动开户、批量确认/日历/账单、设置备份分模块。未配置 Key 时网关为 null。单文件不超过 400 行
│  └─ web/                   # V2 预留目录（V1 不初始化业务代码）
├─ scripts/check.ps1         # 一条命令本地全量门禁（Phase 0 已落地）
├─ .github/workflows/ci.yml  # PR 自动检查（Phase 0 已落地）
└─ docs/                     # adr/、exec-plans/、evidence/、WAIVERS.md、new-project-checklist.md
```

严禁新建 `utils/`、`helpers/` 垃圾桶目录或文件。

## 7. 禁止事项表

| 编号 | 禁止事项 | 原因 | 怎么拦 |
| --- | --- | --- | --- |
| F-01 | `packages/core` 引用 React / RN / Expo / SQLite / 网络 | 保证核心规则在无真机环境秒测 | `architecture.test.ts`（Phase 0 已接入） |
| F-02 | `ui/` 直接打开 SQLite、读写文件或发起 HTTP 请求 | 防止业务规则和 IO 缠进界面 | `architecture.test.ts`（Phase 0 已接入） |
| F-03 | 空 `onUpgrade` 删表或破坏性迁移无备份 | 红线 R-2：真实财务数据绝不能清掉 | `apps/mobile/tests/sqliteMigration.test.ts`（Phase 2A 已接入）：禁止空升级、禁止 `DROP TABLE` 清库；文件库实测 `journal_mode=wal` 且 `foreign_keys=1`；重复迁移幂等；V1 写入的行在 V2 之后仍在 |
| F-04 | 日志写入密钥、金额明细、账户余额、商户/客户名、卡号、票据原图、提示词正文或思维链 | 红线 R-1 与隐私保护 | `logSanitizer.test.ts` + `scripts/scan-secrets.mjs` + `review` |
| F-05 | 新建 `utils/`、`helpers/` | 职责模糊导致垃圾堆积 | `architecture.test.ts`（Phase 0 已接入） |
| F-06 | 单源文件物理行数 > 400 行 | 控制复杂度，便于 AI 精准读写 | `architecture.test.ts`（Phase 0 已接入） |
| F-07 | 运行时使用 WebView 加载 HTML、或请求外网 Tailwind/字体/图标 CDN | 离线可用、安全与原生性能 | `architecture.test.ts`（Phase 0 已扫 WebView 与 CDN 字面量）+ `review` |
| F-08 | 用 JS 浮点数做金额加减乘除 | 杜绝 `0.1 + 0.2 !== 0.3` 财务误差 | `money.test.ts`（Phase 0 已接入）+ `review` |
| F-09 | `ui/` 除 `tokens/` 外写十六进制色值或 `fontWeight` 600 | 颜色和中文强调走 DESIGN.md 令牌，强调只用 700 | `architecture.test.ts`（Phase 4A 已接入）。2026-12-24 `apps/mobile/src/ui/tmpStyleBan.tsx` 被拒，退出码 1，文件已删 |

## 8. 端口与引擎抽象

- `LedgerStore`：账本读写与事务。核心单测用 `MemoryLedgerStore`。手机适配器是 `apps/mobile/src/adapters/sqlite/sqliteLedgerStore.ts` 的 `SqliteLedgerStore`，经 `authorizeWorkspace` 读写，事务使用 SQLite `BEGIN` / `COMMIT` / `ROLLBACK`。
- `AiGatewayPort`：解耦对话推理模型与视觉识图模型（`streamChat` / `extractVision` / `testModelConnection`）。V1 适配器是 `apps/mobile/src/adapters/ai/openAiGateway.ts`，对话和识图各自一套 `baseUrl` / `model` / `apiKey`。探活实现在 `modelProbe.ts`：最小 `POST /chat/completions`，`max_tokens` 为 8，不流式，10 秒超时。V2 换后端代理时只换适配器。
- `FxRatePort`：每日公开汇率缓存 + 内置静态兜底汇率。适配器是 `apps/mobile/src/adapters/fx/fxRateService.ts`，读写已有的 `fx_rates_cache`，不新建表。默认地址是 `https://open.er-api.com/v6/latest/${base}`。报价按字符串小数转成 `rate_e6` 整数，不走浮点乘法。旧的整数 `rate_e6` 响应和可选 `buildUrl` 仍可用。3.5 秒超时由 `AbortController` 中止请求，无响应记一次 `fx_rate_fallback`，`cause` 为 `offline`。同一币对失败后进入 5 分钟内存冷却，冷却期内直接回退兜底且不再打网，不把 fallback 写入 SQLite。发消息改为同步读取当日或最近一条非 fallback 缓存，并在后台异步刷新；后台失败再记一次 `fx_rate_fallback`。
- `PdfPagePort`：PDF 页数读取与单页转 JPEG（供超 5 页选页识图；原 PDF 相对路径和字节不动）。手机适配器是 `apps/mobile/src/adapters/pdf/androidPdfAdapter.ts`，只在 Android 上桥接 `FlowPdfModule`。渲染用系统 `android.graphics.pdf.PdfRenderer`，只读打开，不改原 PDF 字节，不引入第三方 PDF 库。单页最长边超过 1440px 时等比缩小到 1440，不放大小页，画到白底位图，JPEG 质量 78，再把字节交回核心。非 Android 或原生模块缺失时返回 `gateway_failed`。日志仍只有 `pdf_render_done` / `pdf_render_failed` 的 `total_pages`、`selected_count`、`cause`。
- `BackupPort`：`.flowbook` / `.flowclaim` ZIP 魔数识别、瘦身导出、预览、安全快照与互斥恢复。
- `ReminderPort`：本地轻量通知调度（订阅续费、试用截止、信用卡还款、应收应付到期；不做全屏闹钟）。
- `SecretStorePort`：密钥隔离。V1 薄封装是 `apps/mobile/src/adapters/secrets/expoSecretStore.ts`。双模型配置经 `aiConfigStore.ts` 写入，`apiKey` 不进日志和备份。
- `BiometricPort`：`isAvailable()` 与 `authenticate(reason)`。真实实现是 `apps/mobile/src/adapters/security/biometricLock.ts`（`expo-local-authentication`，允许系统锁屏密码兜底）。开关只以布尔值写入 `preferences.json`。没有硬件或未录入时不把账本锁死。重新上锁只发生在 `AppState` 从 `background` 到 `active`。分享面板或文件选择器常见的 `inactive` 回到 `active` 不重新上锁。
- `ShareAndPickPort`：`shareBytes` 把字节写入缓存后调用系统分享；`pickFileBytes` 用系统文件选择器读回字节。实现是 `apps/mobile/src/adapters/sharing/deviceShare.ts`。
- `AppLogger`：结构化脱敏日志。
- `SyncPort` / `AuthPort`（**V2 预留接口**）：V1 不建远程适配器；V2 接入时强制在查询层校验 `workspace_id` 授权集合，`role = accountant` 严禁读取 `type = 'personal'` 的工作区。

## 9. 数据模型与存储（SQLite WAL）

### 9.1 精度铁律
- **金额**：`amount_minor: integer`（最小货币单位整数，如 CNY/HKD/USD 1 元 = `100`；JPY 1 日元 = `1`）。
- **税率**：`tax_rate_bps: integer`（万分比整数，如 6% = `600`，13% = `1300`）。
- **汇率**：`exchange_rate_e6: integer`（10^6 倍定点整数，如 `7.250000` = `7250000`），入账瞬间锁死在 `journal_lines`。

### 9.2 核心表（V1 一次建齐；V2 只加索引和审计锁，不改已有行）

打开连接时先执行 `PRAGMA journal_mode = WAL` 与 `PRAGMA foreign_keys = ON`。版本记在 `PRAGMA user_version`。V1 建表，V2 增加 `journal_lines(entry_id, direction)` 索引，以及 `audit_logs` 的 `BEFORE UPDATE` / `BEFORE DELETE` 触发器（追加写入，拒绝改删）。V3 加建本机提醒表，`down` 只允许在提醒表为空时删除该新增表。升级不删表，没有空的 `onUpgrade`。`rollbackMigration` 只接受带 `down` 的步骤，按版本倒序在一个事务里执行并回写 `user_version`。V2 的 `down` 只删除上述索引和两个触发器，不删账本行。V1 没有 `down`，拒绝退回 0。

1. `workspaces`：`id, type('personal'|'company'), name, base_currency, theme_key, default_account_id, created_at, archived_at`
2. `accounts`：`id, workspace_id, group_kind('liquid'|'valuation'|'receivable'|'liability'), subtype, bank_preset_code, name, card_last4, currency, include_in_net_worth, opening_balance_minor, opening_rate_e6, credit_limit_minor, billing_day, due_day, archived_at`。`card_last4` 只允许 4 位数字或空，不存完整卡号。
3. `categories`：`id, workspace_id, kind('expense'|'income'), name, icon_key, archived_at`
4. `journal_entries`：`id, workspace_id, entry_kind('standard'|'transfer'|'refund'|'reconcile'|'lending'|'borrowing'|'reimbursement_link'|'void'), tx_date, accrual_period, description, category_id, category_kind('expense'|'income'|空), counterparty_id, project_id, source, import_fingerprint, linked_entry_id, parent_entry_id, approval_status('draft'|'pending'|'approved'|'rejected'|'posted'|'voided'), created_by, approved_by, locked_at, created_at, updated_at`。`import_fingerprint` 在非空时按 `(workspace_id, import_fingerprint)` 唯一。`linked_entry_id` 与 `parent_entry_id` 延迟到事务提交时检查外键。
5. `journal_lines`：`id, entry_id, account_id, direction('debit'|'credit'), amount_minor, currency, exchange_rate_e6, base_amount_minor, tax_rate_bps, tax_amount_minor`，并有 `entry_id`、`account_id` 索引（同 `entry_id` 的借方 `base_amount_minor` 和必须等于贷方和，由核心在写入前校验）。
6. `attachments`：`id, entry_id, workspace_id, rel_path, thumb_rel_path, doc_type('receipt'|'vat_special'|'vat_normal'|'bank_slip'|'contract'|'other'), page_count, invoice_no, invoice_date, seller_name, buyer_name, net_minor, tax_minor, gross_minor, verified`
7. `counterparties`：`id, workspace_id, name, archived_at`。`projects`：`id, workspace_id, name, archived_at`。`tags`：`id, workspace_id, name`。`entry_tags`：主键 `(entry_id, tag_id)`。`settlement_links`：`id, workspace_id, from_entry_id, to_entry_id, amount_minor`
8. `period_locks`：主键 `(workspace_id, accrual_period)`，另有 `locked_at`
9. `recurring_rules`：`id, workspace_id, rule_kind('subscription'|'bill'|'salary'), mode('auto_post'|'floating_draft'), name, account_id, currency, amount_minor, billing_cycle, interval_days, next_run_date, auto_renew, trial_end_date, to_cancel, remind_days_before, active, status('active'|'paused'|'cancelled'), last_actual_amount_minor`
10. `tax_templates`：`id, workspace_id, name, rate_bps, archived_at`
11. `fx_rates_cache`：主键 `(workspace_id, base_currency, quote_currency, rate_date)`，另有 `rate_e6, source`
12. `merchant_category_overrides`：`id, workspace_id, merchant_key, category_id, updated_at`，`(workspace_id, merchant_key)` 唯一
13. `audit_logs`：`id, workspace_id, request_id, event, reason_code, created_at`。只插入，V2 起数据库触发器拒绝更新和删除。适配器不把金额、卡号或商户名写进这张表。

### 9.3 旁路文件与备份安全
- **旁路 JSON（不进 SQLite，原子 `.tmp` 替换，损坏移 `.bad`，互斥锁）**：
  - `files/chats/sessions.json` 与 `files/chats/chat-sessions-${workspaceId}.json`：AI 对话历史（上限 30 会话 × 60 轮）。`archiveContract` 拒绝把 `sessions.json` 和 `chat-sessions-*.json` 打进 `.flowbook` 备份。
  - `files/preferences.json`：字体选择、默认隐藏金额、返回按钮开关等轻量偏好。
- **密钥隔离**：AI BaseURL / Model / API Key 仅存 `expo-secure-store`，不进 Git、不进日志、不进备份包。
- **备份与报销包（`.flowbook` / `.flowclaim`）**：
  - 标准 ZIP 封装，识别只看前 4 字节魔数（`PK\x03\x04` / `PK\x05\x06`），不信任文件后缀。
  - 仅打包被引用的原票据文件。单张图片 > 512 KB 时，适配器**不解码图片**，只把压缩包内的副本交给注入的 `ImageCompressor`；本机原图字节不动。长边 1600px / JPEG 82 是压缩器约定，不是本适配器内置编码器。PDF 原件完整保留，字节一致。
  - 对本应用生成的 ZIP32 账本备份和恢复日志，解包时检查目录、条目长度及逐文件 CRC32，校验失败按原有 `corrupt_zip` 拒绝恢复。此检查用于识别意外损坏，不验证文件来源。
  - 恢复前在互斥锁内自动生成 `before-restore-YYYYMMDD-HHmmss-SSS.db` 安全快照（留最近 5 份）。读取现有账本前可调用 `onBeforeSnapshot`。若旁边已有 `-wal` / `-shm`，先读入内存；替换失败时连同数据库一起回写。临时库的 `-wal` / `-shm` 不留在快照目录。包内引用的票据按相对路径写回目标 `files/`。
  - `.flowclaim` 导入前确认目标工作区是 `company`，且清单里的附件都在包内。个人账本记 `backup_failed`，`cause` 为 `workspace_not_company`，不写分录。通过后只进待审队列（`approval_status = pending`），不静默 `posted`。当前入账只接受已锁定汇率的 CNY。
- **会计包（仅公司账本）**：文件名 `FlowBook-Accountant-<账本名>-<YYYY-MM>.zip`，前 4 字节仍是 ZIP 魔数。当前身份的 `authorizedWorkspaceIds` 不含该账本时直接拒绝。`workspace.type !== company` 时装配层与 `accountantPackager` 都拒绝，个人账本数据不进包。包内只有 `ledger-<period>.xlsx`（流水明细、应收应付、项目毛利、报销清单四张表，金额用 `formatMinor`）、`manifest.json`（`kind: accountant_pack`，含 `entriesCount` 与相对路径，不含金额）和该公司账本 `attachments` 引用的原文件。PDF 以存储方式放入（压缩级别 0）。路径必须是安全相对路径，且不得是 `sessions.json`、`chat-sessions-*.json`、`logs/`、`secrets.json` 或 `.env`。成功记 `backup_exported`，`kind` 为 `accountant_pack`，只带 `entries`。
- **本机提醒**：SQLite v3 新增 local_reminders，旧账表原样保留。正式库和隔离测试库分别存事项，Android 以固定库路径和版本号查询，事件只传 ID 与代次。测试重置与 SQLite 业务一起清空提醒，重装配取消过期系统任务。手动备份按原有数据库契约携带事项，系统通知授权及排程记录由设备重新建立。
- **旁路损坏**：读到非法 JSON 时把原文件改名为 `.bad`，返回安全默认值，并记 `sidecar_json_unreadable`（WARN，`cause=invalid_json`，带 `request_id`，不记录文件正文）。

## 10. AI 原生底座（AI Harness）

- **个人工具试验**：精确的「查询账户 名称」和「模拟记账 金额 元」由本机处理。账户查询受当前账本和隐私设置约束。模拟卡片绑定当前账本和对话，只记录本次模拟的界面状态。确认与取消对同一卡片只切换一次状态。
- **语义工具入口**：已开启工具通道的个人对话保留明确的本机快捷操作，其余一次请求交给配置的模型。移动端保留拆分前的语序及语义，替换可识别的敏感实体和当前账本账户，附上当前临时引用、最近一次查询引用及设备时区。隐私模式阻止工具请求。工具目录由网关发送完整说明，模型可以返回工具提案、追问、无需操作或普通答复。原生工具使用显式配置的服务能力和自动工具选择。两种传输生成的提案都受本地字段校验、会话作用域、当前账本和引用授权限制。合成网关通过相同控制器测试分片和断流。真实外部通道默认关闭。
- **个人工具的可选 JSON SSE**：设置中的「流式 JSON」只影响 JSON 工具请求。Android 用 Expo 的正文流读取，跳过思考字段；只在单条选择正常停止并收到完整的 `[DONE]` 事件后解析 JSON。半截、截断、错误终止和 10 秒超时均无提案，不自动重试。原生工具与非流式 JSON 保持原设置。
- **执行证据**：模型返回后，本机核对查询引用是否出现在话语或指代已有查询。模拟金额必须能从用户明确的演练请求中唯一复算。撤回和否定信号阻止工具执行。可识别的模型执行声明以本机说明替换，实际执行状态由本机生成。这些检查覆盖已定义的证据格式，语义边界随独立反例持续检验。

- **三层路由（Workflows before Agents）**：
  - **L0 本地快通道（0ms，不发网络）**：全句严格匹配「好 / 收到 / 谢谢 / 嗯 / 知道了」等确认词走 `ChatQuickReply`。
  - **L1 核心预计算 + AI 表达**：净资产、订阅月均、分类汇总、项目毛利、应收应付全由 `packages/core` 的 `LedgerDigest` 计算，装入动态 `<ledger_digest>` XML。
  - **L2 多模态识图与复杂推理**：最多 5 张图并行请求；PDF > 5 页先弹页码选择器（默认预选首页 + 末页，≤ 5 页自动全选）；个人提取精简字段，公司提取完整税票字段并强制反算校核 `net + tax === gross`。首页「+」展开相册、拍摄、账单导入、PDF 票据。相册和拍摄走 `expo-image-picker`。原图 URI 只留在内存里的确认卡，不写入对话 JSON，也不进日志。识别结果写进对话的句子只有草稿张数和入口，不含商户名、金额、原图地址或 base64。
- **提示词与防幻觉**：规则与排版原则放静态 `system`（吃前缀缓存）；动态 `<ledger_digest>`、短编号映射（`E1/A1` 防 UUID 幻觉）、干净历史、用户句放 XML `user`。检测到账目与当前账本冲突时触发**防串账提示条**，绝不静默切账本。
- **流式、思考档与截断防御**：思考档输出上限 `4096 / 6144 / 8192`（关思考兜底 `3072`）；流式更新 `70ms` 节流；**在空 delta 早退前读取 `finish_reason`**（规避 JSON `null`）；思考烧空正文仅对当次单问关思考重试一次；按 `(endpoint, model)` 缓存 HTTP 400 降级（断网不写永久缓存）；**半截 JSON 仅解出已写正文展示，绝不执行半截写动作**；失败句与未闭合 JSON 永不回传历史。普通问答、查账和寒暄直接输出自然中文或 Markdown。只有用户明确要求记一笔并要确认草稿卡时，才输出单个 JSON 对象。不以 `{` 开头的正文原样作为 `say`。完整或未闭合的 json 代码围栏都先剥开再解析；缺结尾围栏且正文是半截 JSON 时走 `closedSay`，`truncated` 为 true，`draftCards` 与 `actions` 为空，不把残缺 JSON 原文放进气泡。普通 Markdown 代码块仍原样展示。解包后 `say` 与草稿卡都为空时，与网关空正文一样记一次 `ai_request_empty` 并返回 `assistant_empty`，不把空字符串当成功消息。首页流式占位若已是 `{` 或围栏，只展示已解出的 `say`。
- **排版与交互卫生**：原生渲染 6 种块（真粗体 Bold 700、标题、逐行无序列表、有序步骤、暖色提示条、分隔线）；回复卡片超过 4 张默认折叠；统一 `16px` 气泡且思考折叠区嵌在同一气泡内；**草稿按 `workspace_id` 独立存 Zustand**；输入框不画麦克风按钮（复用输入法语音）；发送后收起键盘并滚到底部锚点，严格区分程序滚底与手指拖拽状态。
- **Phase 1B 纯核心落点**（不发网络，不写 SQLite）：`domain/recurring.ts`、`domain/calendarBoard.ts`、`domain/pdfSelection.ts`、`application/useCases/exportCalendar.ts`、`application/digest/ledgerDigest.ts`、`application/assistant/chatQuickReply.ts`、`application/assistant/streamReplyParser.ts`、`application/assistant/replyFormat.ts`。`exportCalendar` 成功时记 `calendar_export_done`，字段只有 `channel` 与 `item_count`。静态 system 不含本轮余额、日期事件、历史或用户提问。半截 JSON 的 `draftCards` 与 `actions` 恒为空。
- **Phase 3 落点**（不改 `ui/`，不跑 prebuild，单测不发真实外网）：`application/assistant/runAssistantTurn.ts`、`application/assistant/extractReceipts.ts`，以及 `apps/mobile/src/adapters/ai/`、`secrets/`、`fx/` 和 `state/chatWorkspaceStore.ts`。思考档输出上限是 `4096 / 6144 / 8192`，关思考是 `3072`。HTTP 400 的思考参数降级只留在该网关实例内存，键是 `(baseUrl, model)`；断网、超时和 HTTP 5xx 不写入。识图只产出待确认草稿。公司税票不平返回 `totalsMismatch`。另一账本的建议走 `crossWorkspaceAlert`，不改当前工作区。

## 11. 运行日志与可观测性

- **目标**：任意一次失败拿着界面或诊断页里的 `request_id`，就能定位停在 UI、核心规则、SQLite、导入导出、还是 AI 网关哪一层。
- **单行格式**：`ISO时间 | LEVEL | event | request_id | module | key=value ...`（换行转空格）。
- **级别**：`ERROR`（本次失败）、`WARN`（重试/降级/异常配置）、`INFO`（核心写入与完成节点）。
- **去向与保留**：`files/logs/flowbook-YYYY-MM-DD.log` 异步单队列落盘；**保留 2 天（今天 + 昨天）**；单日超 **512 KB** 截尾保留最近 **256 KB** 完整行；设置页提供查看与合并导出。
- **核心事件表**：

| 事件 | 级别 | 触发时机与允许字段 |
| --- | --- | --- |
| `reminder_saved` / `reminder_failed` | INFO / WARN | 本机提醒保存、编辑、取消、读写或排程失败（`reason_code`） |
| `assistant_tool_pilot` | INFO | 个人本地工具预览或结果（`route`、`reason_code`、可选 `duration_ms`） |
| `assistant_posting_review` | INFO | 关联当前 request_id。只记 reason_code（allow、deny、invalid_review、rate_limit、http_failed、transport、timeout）及 duration_ms，禁止写入原话、账户或密钥。 |
| `assistant_tool_request_timing` | INFO | 移动装配显式开启时记录单次工具请求。字段为 `outcome`、`last_stage`、`elapsed_ms` 和实际取得的 `preparation_ms`、`response_headers_ms`、`first_body_chunk_ms`、`body_read_ms`、`parse_ms`，流式另记 `first_content_ms` 与 `parameters_complete_ms`。首块是客户端可观察到的第一个非空正文块。平台仅支持缓冲正文时省略该字段。 |
| `assistant_tool_turn_timing` | INFO | 同一请求号下，应用返回工具回执后记录 `send_message_ms` 与可取得的 `post_response_local_ms`。单调时钟，跳过未完成的分段；诊断默认关闭。两类事件均不含正文、地址、模型标识或认证数据。 |
| `entry_saved` / `entry_voided` / `entry_rejected` | INFO / ERROR | 入账、红字冲销、规则拒绝（`entry_kind`, `reason_code`） |
| `reconcile_done` / `settlement_done` | INFO | 余额校准、多笔核销（`count`） |
| `account_calibrate_failed` | WARN | 余额校准失败。字段只有 `reason_code` 与 `currency`。找不到账户时 `currency` 为 `UNKNOWN`。不记金额、余额或账户名 |
| `period_locked` | INFO | 月份封账成功（`count`：被打上 `locked_at` 的分录数）。拒绝仍走 `entry_rejected` |
| `bill_import_done` / `bill_import_failed` | INFO / ERROR | 账单导入汇总（`added`, `transfer`, `skipped`, `cause`） |
| `backup_recovered` | WARN | 打开正式库前完成中断回滚（`request_id`、`reason_code=interrupted_restore`） |
| `backup_failed` | WARN | 设置层恢复读写或暂存清理异常（`request_id`、`reason_code=restore_io/temp_cleanup`） |
| `backup_exported` / `backup_restored` / `backup_failed` | INFO / ERROR | `.flowbook` / `.flowclaim` / `accountant_pack`（`kind`, `entries`, `cause`）。`accountant_pack` 只出现在导出和失败，不出现在恢复 |
| `ai_request_done` / `ai_request_retry` / `ai_request_empty` / `ai_request_failed` | INFO / WARN / ERROR | AI 调用（`mode`, `model`, `duration_ms`, `in_chars`, `out_chars`, `reasoning_chars`, `finish_reason`, `http_status`, `drop`, `truncated`, `gear`）。HTTP 200 流结束只记一次 `ai_request_done`。`ai_request_empty` 只由 `runAssistantTurn` 记一次：网关正文为空，或解包后 `say` 与草稿卡都为空。同一次回合只走其中一条。不写提示词、回复、思维链或图片字节 |
| `pdf_render_done` / `pdf_render_failed` | INFO / ERROR | PDF 渲染（`total_pages`, `selected_count`, `cause`）。Phase 3 由 `extractPdfReceipts` 发出 |
| `scan_rejected` | WARN | 识票在写入前被拒绝。只记 `reason_code`：`scan_busy`、`context_changed`、`workspace_mismatch`、`camera_denied`、`photo_failed`、`attach_threw`。不记图片、路径、金额或商户 |
| `fx_rate_fallback` | WARN | 公开汇率不可用，改用内置表（`cause`: `offline`\|`http_status`\|`invalid_body`，`quote_currency`，HTTP 失败另有 `http_status`）。不记响应正文，不记 `rate_e6` |
| `calendar_export_done` | INFO | 日历导出（`channel`: `ics`\|`gemini_prompt`, `item_count`） |
| `settings_saved` / `log_export_done` | INFO | 设置变更（仅布尔/枚举名：`chat_configured`、`vision_configured`、`font_preference`、`privacy_hidden`、`biometric_lock`，以及 Phase 1A 的 `include_in_net_worth`）。合并导出成功走 `log_export_done`，只带 `request_id` |
| `font_load_failed` | WARN | 启动时 `expo-font` 加载本地 Inter 失败。只记 `reason_code`（异常类名）。不阻塞启动，界面回退系统字体 |
| `sidecar_json_unreadable` | WARN | 旁路 JSON 损坏并改名为 `.bad`（`cause`: `invalid_json`）。不记录文件正文 |
| `ui_render_failed` | ERROR | 界面渲染未捕获异常。只记 `reason_code`（异常类名）。不记堆栈，不记异常消息正文 |
| `ai_request_rate_limited` | WARN | 本地频次或日配额拒绝 AI 调用。只记 `mode` 与 `reason_code`。不发网络。不写提示词、密钥、回复或图片 |
| `js_unhandled_error` | ERROR | 未捕获的 JS 异常。只记 `version`、`platform`、`error_code`、`fatal`。不记堆栈和异常消息 |
| `js_unhandled_rejection` | ERROR | 未处理的 Promise 拒绝。只记 `version`、`platform`、`error_code`。不记堆栈和拒绝原因原文 |

- **界面兜底（M-05，Phase 0 已落地）**：`apps/mobile/App.tsx` 外层是 `AppErrorBoundary`。未捕获的渲染异常只向用户显示人话「应用发生意外错误，请重试或导出诊断日志」和 `request_id`（`err_` + 毫秒时间戳）。堆栈不进界面。日志走注入的 `AppLogger`，界面不写文件、不发网络。Phase 2B 的 `RollingFileLogger` 已按本节格式落盘，并提供 `flush()` 与 `exportMergedLogs(requestId)`。设置页可以查看并导出最近 2 天脱敏日志。真机导出未核实。
- **Phase 2B 已记的事件**：`bill_import_done` / `bill_import_failed`（字段只有 `added`、`transfer`、`skipped`、`cause`）、`backup_exported` / `backup_restored` / `backup_failed`（`kind`、`entries`、`cause`）、`log_export_done`、`sidecar_json_unreadable`。导入和备份日志不写金额、商户名或单号。
- **Phase 3 已记的事件**：上表中的 `ai_request_*`、`pdf_render_*`、`fx_rate_fallback`，以及双模型配置保存时的 `settings_saved`（只有 `chat_configured`、`vision_configured` 两个布尔值）。HTTP 200 空正文不记 `ai_request_empty`。不记 `apiKey`、完整 URL、提示词、回复、思维链、金额或图片字节。
- **Phase 4B-2 已记的事件**：没有新事件名。偏好保存的 `settings_saved` 只有 `font_preference`（`system_inter` 或 `noto_sans_sc`）和 `privacy_hidden`。日历导出仍只有 `channel` 与 `item_count`。双模型保存仍只有 `chat_configured` 与 `vision_configured`。界面和日志不回显明文 `apiKey`。
- **Phase 4C 已记的事件**：`backup_exported` / `backup_failed` 的 `kind` 增加 `accountant_pack`（只带 `entries` 或 `cause`，不带金额、账本名、描述）。生物识别开关的 `settings_saved` 只有 `biometric_lock`。字体加载失败记 `font_load_failed`，只有 `reason_code`。
- **Phase 5A 已记的事件**：没有新事件名。模型探活复用 `ai_request_done` / `ai_request_failed`，字段仍是上表那一组。`in_chars` 为探活词长度。不记 `apiKey`、授权头或响应正文。汇率失败仍只记一次 `fx_rate_fallback`，不记 `rate_e6` 和响应正文。
- **Phase 14.2** 复用 `scan_rejected` 与 `request_id`，只记 `reason_code`（相册拒绝、附件读取失败、原币缺失、账户币种不匹配、上下文失效及核心错误码）。PDF 缓存 URI 与页码仅随内存草稿生存，未进入正式 attachments、日志或聊天 JSON。对话持久化仅写通用历史提示。批量沿用逐笔提交，遇错停止并返回实际进度。
- **Phase 14.1 已记的事件**：新增 `scan_rejected`。识票忙、账本或对话已换、确认时账本不一致、相机拒绝、拍照失败、附件流程未捕获异常，都只记这一条和 `reason_code`。不记原图、PDF 路径、金额或商户名。
- **Phase 6 已记的事件**：新增 `account_calibrate_failed`。只在 `calibrateAccount` 失败时记一次。流动资金缺少同账本、同币种、未归档且 `includeInNetWorth === false`、名为「校准调整」的账户时，先按需创建这条隐藏户，再调用 `reconcileBalance`。成功不记该事件。主题 id、公司独立主题开关和思考档只写入 `preferences.json`，不新增 `settings_saved` 字段。对话历史按账本写在 `files/chats/chat-sessions-${workspaceId}.json`。成功的助手回合可以另存可选的 `thinking` 与 `thoughtSeconds`，这两项不进入 logger。`isForbiddenArchivePath` 同时拒绝 `sessions.json` 与 `chat-sessions-*.json`，两者都不进 `.flowbook` 或会计包。`degraded: true` 的失败句不写入该文件，也不进入下一轮 `history`。
- **绝对禁止写入日志**：`apiKey`、`api_key`、`authorization`、`token`、`password`、`secret`、具体金额、账户余额、卡号、商户/客户/联系人姓名、票据原图、用户提示词正文、AI 回复正文、AI 思维链。`LogSanitizer` 按拆词丢掉含 `amount`、`balance`、`card`、`merchant`、`counterparty`、`prompt`、`content`、`reasoning`、`thought`、`image` 的键。最后一个词是 `chars` 或 `count` 的计数键保留，例如 `in_chars`、`out_chars`、`reasoning_chars`、`selected_count`、`item_count`。`reason_code` 保留。
- **指标与链路**：未落地（V1 纯本地离线）。

## 12. 测试策略与 CI 门禁

- **测试层级**：① `packages/core` 单测与 `architecture.test.ts`（Vitest，毫秒级免真机）；② `apps/mobile/tests` 适配器契约（Phase 2A 起用 Node 内置 `node:sqlite` 打开真实文件库；Phase 2B 增加 XLSX 导入、`.flowbook`/`.flowclaim`、旁路 JSON 与滚动日志；Phase 3 增加注入 `fetchFn` 的 AI 网关、汇率缓存、内存密钥配置和 Zustand 状态；Phase 4C 增加会计包、内存生物识别端口、内存分享端口和开源字体名。Phase 5A 增加 `phase5aUiPolishContract.test.ts`（侧滑返回、模型探活、收付账户过滤、公开汇率整数和 34 个银行简称）。Phase 6 增加 `phase6UiV2AndFixesContract.test.ts`（外币校准懒建隐藏户、资产页隐藏过渡户、后置币种格式、10 套主题与偏好不覆盖、按账本隔离的会话和侧边栏返回）。这些测试不 import Expo 原生模块。真机 Expo 驱动不在这组测试里跑）；③ 真机手测与截图核对（未测写「未核实」）。
- **门禁状态**：

| 编号 | 工具 | 内容 | 状态 |
| --- | --- | --- | --- |
| C-01 | `scripts/check.ps1` | 类型检查 + 架构门禁 + core 单测 + `apps/mobile` SQLite / 导入 / 备份 / 日志 / AI 网关 / 汇率 / 状态 / 核心 5 屏、日常 7 屏与工具冷启动 6 屏契约 + 空 catch/密钥基础扫描 | **已落地**（2026-12-23 本地退出码 0；故意违规退出码 1）。Phase 2A 起 `pnpm test` 同时跑两个包。Phase 2B 本地 2026-12-24 退出码 0（30 test files，94 tests，0 skip）。Phase 3 本地 2026-12-24 退出码 0（34 test files，122 tests，0 skip）。Phase 4A 审查修复后 2026-12-24 退出码 0（35 test files，131 tests，0 skip；core 24/85，mobile 11/46）。首交曾记 129 tests / mobile 11/44，以审查修复后的 131 为准。Phase 4B-1 首交 2026-12-24 退出码 0（36 test files，136 tests，0 skip；core 24/85，mobile 12/51）。审查修复后同日退出码 0（36 test files，137 tests，0 skip；core 24/85，mobile 12/52）。Phase 4B-2 首交 2026-12-24 退出码 0（37 test files，143 tests，0 skip；core 24/85，mobile 13/58）。审查修复后同日退出码 0（38 test files，147 tests，0 skip；core 24/85，mobile 14/62）。Phase 4C 同日退出码 0（39 test files，151 tests，0 skip；core 24/85，mobile 15/66）。审查修复后同日退出码 0（39 test files，153 tests，0 skip；core 24/85，mobile 15/68）。Phase 5A 同日退出码 0（40 test files，161 tests，0 skip；core 24/85，mobile 16/76）。Phase 6 同日退出码 0（41 test files，166 tests，0 skip；core 24/85，mobile 17/81）。Phase 6 审查修复 2026-12-25 退出码 0（42 test files，171 tests，0 skip；core 24/85，mobile 18/86） |
| C-02 | GitHub Actions `ci.yml` | PR 干净环境按锁文件安装并跑全量检查 | **已通过**于 `f962c81`（run `51333518114`）和 `014bb79`（run `51337975066`，9 tests，0 skip）。其后的文档提交以它自己的 PR `check` 为准 |
| C-03 | 分支保护 | `main` 仅经 PR 合入且要求 CI 绿灯 | **已落地**（2026-12-23 `PUT repos/wisdom-km/FlowBook/branches/main/protection` 退出码 0：必须经 PR，必需检查 `check`（GitHub Actions app_id 15368，strict），禁止 force push，禁止删除分支，管理员不可绕过。核准人数为 0） |

## 13. 开发环境与构建说明

- **Monorepo 包管理**：`pnpm` workspace（提交 `pnpm-lock.yaml`）。
- **移动端构建**：Expo Prebuild / Dev Client，本地 Android Studio 打开 `apps/mobile/android` 编译装机；复用本机 JDK `D:\Andiord\jbr` 与 Android SDK `D:\DevAndroidSdk`（写入本地 `local.properties`，不入 Git）。Debug APK 在该目录执行 `.\gradlew.bat assembleDebug`，产物在 `app/build/outputs/apk/debug/`。本地安装包再复制到仓库根目录 `apk/FlowBook-debug.apk`。根 `.gitignore` 同时忽略 `*.apk` 与 `/apk/`，两处都不提交。Debug 变体不内嵌 JS bundle。Phase 5A 另编 Release：`JAVA_HOME=D:\Andiord\jbr`，在 `apps/mobile/android` 执行 `.\gradlew.bat assembleRelease`，产物在 `app/build/outputs/apk/release/`，本地安装包复制到 `apk/FlowBook-release.apk`。Release 变体内嵌 `assets/index.android.bundle`。Phase 6 起本地安装包改复制到 `apk/流记-release.apk`，并删除旧的 `apk/FlowBook-release.apk`。字节数记在 `docs/exec-plans/phase-6-ui-v2-themes-and-fixes.md`。两处都不提交。Windows 上 pnpm 路径会超过 260 字符。`apps/mobile/android/build.gradle` 把库模块的 CMake 暂存目录改到同级 `cxx-staging/`（已 gitignore）。SDK 自带 Ninja 1.10.2 仍无法 stat 超长目标文件；本机已换成官方 Ninja 1.13.1，原件备份为 `cmake\3.22.1\bin\ninja-1.10.2.exe`。
- **Android 包名**：`io.github.wisdomkm.flowbook`。
- **桌面显示名**：`流记`。仓库名、slug 与包名仍是 `FlowBook` / `flowbook` / `io.github.wisdomkm.flowbook`。Phase 6 自适应图标是 `drawable/ic_liuqi_bg.xml` 与 `drawable/ic_liuqi_fg.xml`。

## 14. 质量属性场景

- **财务准确性**：任意一笔复杂交易（多币种实扣、拆单、垫付联动、退款），借贷和差额严格为 `0`（整数分）。流水按日汇总只由核心 `summarizeDayFlow` 计算，UI 不累加金额。跳过 `approvalStatus === voided` 与 `entryKind === void`。标准支出计入 `expenseMinor`，退款冲减 `expenseMinor`（与净支出同一口径，不记成收入），标准收入计入 `incomeMinor`。转账、借贷、校准不计入。金额为 0 时界面显示 `0.00`，不用 `-0.00` 或 `+0.00`。
- **沉浸式底栏**：`MainActivity` 在 `super.onCreate` 之后用已有的 `WindowCompat` 把内容铺到系统栏下面。状态栏和导航栏透明。API 29 起关闭 `isNavigationBarContrastEnforced` 与 `isStatusBarContrastEnforced`。`styles.xml` 同步 `windowLightNavigationBar` 和两项 `enforce*Contrast=false`。不新增 Gradle 依赖。Dock 背景是 `theme.dock`，Tab 行最小高度 58，图标 24，底部用 `insets.bottom` 的同色块铺到物理底边。主壳只避开顶和左右；冷启动、栈页、覆盖层和确认卡的 `SafeAreaView` 含底部。侧栏盖住状态栏和导航栏，内容用 `insets.top` 与 `insets.bottom` 内缩。键盘打开时主壳不画 Dock。Android 由 `MainActivity` 用 IME inset 收缩 content 高度；`KeyboardSafeView` 在 Android 不再按 `endCoordinates.height` 垫高。iOS 仍用 `KeyboardAvoidingView` 的 `padding`。生物识别开放态根视图只有 `flex: 1`，不给整棵子树加 12px 内边距；不可用提示单独包 12px。
- **思考展示与估值预设**：助手回传 `thinking` 与 `thoughtSeconds`。思考正文可以进会话 sidecar，供气泡折叠展示。任何 logger 事件仍只保留 `reasoning_chars`，不写 `reasoningText` 或 `thinking`。`BANK_PRESETS` 保持 34 项。黄金、定投、股票、期权、定期、数字资产和固定资产在独立的 `VALUATION_PRESETS`。日历星期与日期共用 `flex: 1` 列。
- **Phase 8 键盘与发布**：Android 在 `setDecorFitsSystemWindows(window, false)` 之后用 `WindowInsetsCompat.Type.ime()` 设置 content 根视图的 `paddingBottom`。键盘关闭时该值为 0，Dock 仍贴物理底边。`KeyboardSafeView` 在 Android 不再累加 `endCoordinates.height`。`FlowBottomSheet` 只在 iOS 监听键盘。首页输入为单行，`returnKeyType="send"`。运行时版本常量是 `packages/core/src/version.ts` 的 `APP_VERSION` 与 `DB_SCHEMA_VERSION`。落盘日志每行带 `version`，调用方已写的同名字段不覆盖。对话和识图在发网络前走 `createAiRateLimiter`（默认每分钟 20 次、自然日 200 次）。超限记 `ai_request_rate_limited` 并返回 `rate_limited`。`installGlobalErrorCapture` 记录 `js_unhandled_error` 与 `js_unhandled_rejection`。
- **可诊断性**：AI 返回空正文或断网失败时，界面给出带 `request_id` 的人话提示，导出脱敏日志可在 1 分钟内定位 `finish_reason` 与出错层级（定位耗时待定标）。
- **可恢复性**：误导入账单或误删数据前必有本地快照，破坏 `.flowbook` 包后导入失败不损坏现有账本。

## 15. 决策记录

全部关键架构决策见 [`docs/adr/`](docs/adr/)：`0001` 档位与范围、`0002` 技术栈与复式模型、`0003` AI Harness 与多模态、`0004` 日志与备份、`0005` Stitch UI 与开源字体图标。

### Phase 14.3

文字识票列出建议方向、日期、原币及账户提示。未知或与已识别的原话矛盾时不发布相应的草稿。银行回单需要明确资金方向。账户名和尾号仅在本机账本匹配，未唯一匹配时确认页需显式选择。发送附件识图由用户在系统选择器前确认，PDF 手动选页后再次确认范围。既有原件未迁移，历史附件仅在现有会计包能力内处理。

会计包的月度流水、报销、项目和附件使用同一账本、账期与已入账/已审批范围。附件须关联该流水，跨账共用路径及保留文件名被拒绝。应收应付表单独维持余额口径。账本路径规则继续沿用备份的安全路径与禁止路径检查。

### Phase 14.4 隔离测试空间

正式路径照旧。测试空间使用应用私有目录 `isolated-test-space-v1`，内有 `sandbox.db`、独立日志和按代编号的业务文件目录。设置进入时重新装配控制器、会话与队列，本机固定回复，不初始化真实网关、联网汇率、真密钥、外部选择器或分享。测试通用备份与外部导入拒绝执行，避免与正式备份混用。退出或重启返回正式空间，测试记录可重新进入查看。

仅测试库拥有 `test_space_epoch`、`test_import_batches` 及批次和反向关联索引。重置先确认数量，在同一事务清测试流水、分录、关联、待办和锁期，保留工作区、账户、期初余额和只追加审计。递增文件代并重建控制器，旧回调的数据库及文件端口随代过期。启动时重试清理旧代目录，清理范围为固定父目录的旧代子目录，不跟随附件记录中的外部路径。

合成数据以批次入库，复用核心复式分录校验。撤销按批次，检查关联退款和核销、封账、凭证及状态变化，在事务内再次核验。事件 `test_space_reset`、`test_space_imported`、`test_space_import_undone` 记请求号及数量。失败事件 `test_space_change_failed`、`test_space_cleanup_pending` 只记原因码。

### Phase 15.1 提议

私有原件、页组授权和公司副本的变更提议见 [ADR 0007](docs/adr/0007-private-evidence-and-controlled-export.md)。[执行计划](docs/exec-plans/phase-15-1-private-evidence-design.md)列出隔离合成证据与实施门禁。上述 9.2、9.3 为现行契约，提议尚未实施。

### 16.1/16.2 资产读取专项

资产通过按授权账本、资金账户分组的 SQLite 聚合端口读取借贷原币和锁定本位币金额。核心继续负责余额符号、开账汇率、实时参考折算及总额，保留既有冲销语义。超出 JS 安全整数范围的方向聚合退回逐行核心校验。跨账分录拒绝读取，账户展示资料一并读取，未引入资产缓存或数据库迁移。

本地余额、当日或历史缓存与离线参考估值先显示。只对有非零纳入净资产的跨币种头寸更新参考价，同时处理非 CNY 本位币报价。后台同账本/币对/日期请求合并，成功刷新时重读当下余额。UI 按账本、刷新代与隐私状态采用结果，离开资产或切账的晚到响应不更新画面。不覆盖记账锁定汇率。资产加载失败事件 `asset_read_failed` 只包含请求号与 `reason_code`。

真机反馈跨币种对话以本地明确字段校验候选卡。估算经独立 FX 端口和交易日来源校验，既有 latest 查询的无日期证明缓存不作为估算依据。用户可改日期、原价、实扣和本位币金额，再确认一次写入一个复式分录。分类借方为本位币，资金贷方为结算原币，双方本位币金额相等。现有 journal_entries.source 以 kind=priced_settlement 的 JSON 保留原价、实扣/估算标识和参考日期来源，不新增表。流水详情展示原价和结算性质，统计沿用锁定本位币。失败沿用 scan_rejected，仅记 reason_code。

### 真机反馈 B 批提醒
- 明确的提醒指令在本地先于模型处理。以设备日期与时区解析，保存时锁定 UTC 触发时间，保留所选本地日期和时间。事项本身不触发任何记账、订阅或支付。
- Android 监听启动重排。具备准时提醒授权用 exact alarm，否则用允许空闲时运行的近似调度。通知权限关闭时保留事项；勿扰及厂商限制由系统决定。不用全屏意图或唤醒锁屏界面。通知提供停止、五分钟后提醒和打开事项。

助手记账 `ledger.post` 只在明确的单笔个人人民币情形提出。独立语义复核仅使用相同脱敏原话，和工具请求共享 10 秒上限，并在 `assistant_posting_review` 记录请求号、耗时及结构原因码。金额、方向、临时引用与业务日由本机核验。记账与幂等键使用现有复式账本事务和按账本唯一的指纹字段，编辑金额由同事务冲销和重记。持久化聊天只保存可回查的流水编号，历史回执由当前账本读取，不向模型提供流水内容。

### 个人真机测试与到期处理
测试空间默认本机替身。仅在明确选择本次联网后使用已有 Ark Kimi 对话凭据，限定流式工具及独立语义复核。工具上下文和读写全部沿用测试数据库、测试文件与测试日志。离开后失效，禁用外部文件、识票、备份与通用聊天。沿用 assistant_tool_pilot / assistant_posting_review 日志，仅记请求号与结构化结果。
到期未处理按 notify_at 判定，用户确认复用 dismissed 状态与 revision，事件 reminder_saved。不会扣款或改变订阅。负债使用现有 credit_limit_minor、billing_day、due_day 和复式分录，日历为还款日提示，不推断银行应还账单。
## 信用记账调用链

prepareAccountContext 根据当前账本档案映射账户名称、预设别名与尾号，按账户 ID 去重，临时引用与紧邻数字分词。仅向模型补充临时信用账户引用。ledger.post 的 repayment 动作要求 accountRef 与 creditRef 分别为流动账户与信用账户，本句双引用、金额和日期须可复算，独立语义复核通过才执行。还款描述只按本机两端账户生成。postAssistantPersonal 在事务内校验原指令指纹、双方分录与既有欠款，复用 transferInTransaction。原话回查已冲销记录，不复活旧交易。仅余额查询可继承最近已入账的账户，无法用上下文完成扣款授权。

真实回归使用已有 FLOWBOOK_LAB_TEST 安全注入方式，FLOWBOOK_CREDIT_SUITE 取 cards 或 wallets，分别运行 pnpm --dir apps/mobile exec vitest run --config vitest.credit-live.config.mts。仅使用合成数据和真实方舟 Kimi，另存每步余额及动作类型，限制每组最多 20 次 HTTP 调用，不自动重试。

同一会话中，从单一账户余额追问账单时，只有模型延续该账户或明确引用已展示的同一账户才沿用。全部账户汇总清除单卡范围，不将查询上下文当作下一笔还款的账户授权。

## 还款纠错
JSON 预览只接收单字段 repayment.edit / repayment.void，原生 ledger_change 使用完整原话。两者交给 repaymentChange 用本地金额证据与本轮开始之前冻结的账本、对话及交易标识创建预览。changeAssistantRepayment 在事务中重新校验原分录、重复及余额，先冲销后按需重记。FLOWBOOK_CHANGE_TEST=YES 配合原 credit-live 的 cards 和 wallets 两组进行独立合成数据验证。


### 正式空间清理

正式空间重置复用 exportFlowbook 和 restoreBackup，用新建空库替换原库，保留审计触发器。snapshots/reset-时间-请求号/ 存放回读校验的 ledger.flowbook 和独立 chats 副本。重建控制器并重新协调通知。mobile.settings 记录 main_reset_done（request_id、会话文件数）及 main_reset_failed（request_id、reason_code），不包含正文或金额。

Android 使用 Expo SQLite serializeSync 导出数据库镜像。重置前还要打开镜像，核验 quick_check、外键和关键计数。


## 个人助手与日历导出补充

个人工具通过严格的 JSON 参数解码进入 assistantPilot。entry.change 复用原流水更正及红字冲销事务，校验当前会话、原始金额和账户。subscription.add 和 subscription.cancel 通过 subscriptionPreview 生成本机操作卡，确认前重新读取账户和计划并核验快照，使用 AppLedger.saveRecurringRule，禁止由此写入分录。导出层将已展开的周期实例标为单次事件，保留本地提醒的浮动时间，避免重复创建日程。

## 信用还款与口语提醒

个人流式 JSON 只在已知信用账户上归一化重复的同一消费账户引用。还款双方必须是原话可核验的不同账户，原始金额与引文按分核对。语义提案和独立记账复核共用 10 秒预算，分别限制 2048 和 768 输出 token。请求与读体受超时信号约束，失败不重试。按 request_id 关联可选的分段计时及 assistant_posting_review，复核只记耗时与 allow、deny、invalid_review、http_failed、rate_limit、timeout 或 transport，不记原话与密钥。相对日期偏移经本机日历计算，未独立核实的日期只可预览。整日查询只为同一作用域的下一轮提供查询类型，省略事项与结果。

## V1 正式使用前复核

- 个人订阅规则保持数据库 v4 兼容。到期在日历提示。自动写入、生成待确认草稿另行验收。取消本地规则不终止服务商扣款。
- 账务修改和撤销只引用本轮冻结的当前账本、原分录与原借贷行。可选的模型金额仅作一致性核对，必须是正整数分且与用户原文独立解析值相同。按钮仍需确认。重复交易确认绑定当时的候选集合。禁止单侧冲销联动凭证，已关联退款或核销时先处理关联记录。入账事务在提交前检查余额可表示性。
- 双行支出按原实付原币及本位币双重限制退款。以累计实际退回比例按最小单位分摊，部分退款预留可表示的尾差，最后一次按原值补齐。既有历史凭证不重算。资产列表过滤余额为零的归档账户，历史明细保留。
- 外部恢复先在临时 SQLite 中检查结构、版本、完整性、借贷平衡、币种和附件清单。纯本位币分录要求原值一致。正式库恢复需要可用账本，内部清空流程单独允许空白模板。从设置导入前明确说明替换范围。生物识别开关沿用本机状态，原有金额隐藏偏好不能被导入文件关闭。
- 关闭当前库后在私有 `snapshots/restore-pending.zip` 暂存原库、WAL/SHM 与将被覆盖的文件，写后读回核对，完成后移除。下次启动在打开正式库前检查日志并幂等回滚，失败保留日志。此文件含账本数据，不对外分享。另有清空前快照，清空并非不可恢复擦除。没有引入数据库结构变更。重新打开账本递增会话代次，同 ID 旧操作也失效。

### V1 稳定性复验

- 方舟 plan/v3 的 Kimi K3.2 Flash 流式低思考配置使用 JSON 对象约束；仅根据最近已入账凭证是否存在省略不可用的改账说明。仍要求完整终止信号、严格字段、同一总时限及独立入账复核。核验无结果时，个人还款只可读取已入账的同日、同向、同付款和信用账户、同分值转账，匹配时返回只读提示 posting_unverified_duplicate，不能据此生成写入授权。主动拒绝不触发该提示。
- preferences.json 原子替换遇到中断时，主文件完整则保留，否则恢复上一份 .replacing 文件。启用生物识别后探测异常保持锁定；没有硬件或未录入的既有处理不变。旧的异步认证不跨越重新上锁生效。
