# RULES — FlowBook 协作与门禁规则

适用对象：所有人类开发者与 AI 编码工具（包括本机终端 `Grok CLI`、Antigravity 等）。
冲突优先级：`用户当场的明确指示 > RULES.md > ARCHITECTURE.md > PRD.md > 聊天记录`。

## 1. 编码约定

- TypeScript 全仓开启 `strict: true`，禁止新增 `@ts-ignore` 或无理由 `as any`。
- **金额严禁使用 JS `number` 浮点小数做算术运算**；统一使用整数最小货币单位 `amount_minor` 与 `packages/core` 提供的金额计算模块。
- **业务规则只住在 `packages/core`**；界面只接收普通 DTO 和 `Result` 错误码，把错误码翻成人话。
- 禁止空 `catch {}` 吞错；失败必须记带 `request_id` 的日志，或把结构化原因交回上层。
- 禁止用 `TODO` 注释代替尚未实现的业务规则。
- 单个源文件物理行数上限 **400 行**（超过必须拆模块）；严禁新建 `utils/`、`helpers/`。
- UI 样式严格引用语义 Token（`tokens.ts`），严禁硬编码散落十六进制色值；中文强调用 **Bold 700**（禁用 SemiBold 600）；数字全站 `tabular-nums`；触控热区 ≥ 44×44。

## 2. 日志规则

- **L-01**：每个跨边界错误只记一次，带 `request_id` 和 `reason_code` / 异常类名；绝不把堆栈吐给用户看。
- **L-02**：`packages/core` 只依赖注入的 `AppLogger` 接口，禁止裸 `console.log` / `console.error`。
- **L-03**：新增外部调用或写入边界，必须新增结构化日志事件并同步更新 `ARCHITECTURE.md` 第 11 节事件表。
- **L-04**：严禁记录密钥、token、具体金额、余额、卡号、商户/客户/联系人名、票据原图、提示词正文、回复正文和思维链。
- **L-05**：用户界面提示必须是人话；助手/导入/恢复失败可附可复制的 `request_id`。
- **L-06**：日志留存 2 天，单日超 512 KB 截尾保留最近 256 KB 完整行。

## 3. 测试与验收纪律

- 测试命名建议清楚描述结果与条件（可附 `AC-xx` 编号，例如 `rejects unbalanced entry when debit sum != credit sum (AC-01)`）。
- 同一提交的全量检查（`.\scripts\check.ps1`）只跑一次；失败时只重跑失败项排查。
- `skip` / `.only` 视为失败，不准靠跳过或放宽断言来刷绿。
- **跳过 Git hook（如 `--no-verify`）不算通过**。
- 没在真机上跑过的流程必须诚实写「未核实」，绝不编造结果（红线 R-3）。

## 4. 依赖引入与版权规则

- 新增任何依赖前必须说明：**用途、许可证、体积、替代方案**，并更新锁文件（`pnpm-lock.yaml`）。
- 允许基础白名单：React Native / Expo SDK（`expo-sqlite`、`expo-secure-store`、`expo-local-authentication`、`expo-file-system`、`expo-sharing`、`expo-document-picker`、`expo-image-picker`）、`zustand`、`vitest`、`typescript`、`lucide-react-native`、SIL OFL 1.1 开源字体（`Inter`、`Noto Sans SC` Regular/Bold）、开源银行矢量图标（`cellier/bank-icon-cn`、`icongo/bank-logos`、`datatrans/payment-logos`）。
- **严禁**：① 引入第二套数据库 / 状态管理 / HTTP 客户端；② 引入 WebView 或运行时 CDN；③ 提取打包 Apple San Francisco / 苹方等闭源字体，或把 MiSans 等禁止单独分发的品牌字体提交进公开仓库。

## 5. 分支、提交与 PR

- 一次提交只做一个有边界的切片（如 Phase 0、Phase 1a），不要把多个模块混在同一笔提交。
- 提交说明简洁准确；严禁 `git push --force`、严禁直推已保护的 `main`、严禁提交密钥/真实 `.db`/`.apk`/`.flowbook`。
- 发起 PR 时使用 `.github/pull_request_template.md`。

## 6. Agent 绝不能做的事

| 编号 | 禁止事项 | 兜底机制 |
| --- | --- | --- |
| N-01 | 把密钥写进代码仓库、日志、安装包或 `.flowbook` 备份包 | Red Line R-1；`LogSanitizer`；密钥扫描 |
| N-02 | 无安全快照就删除、覆盖或破坏性迁移真实用户账本 | Red Line R-2；互斥锁与快照机制 |
| N-03 | 没跑真实命令就宣称「测试通过 / 完成」 | Red Line R-3；审查必核命令、退出码与完整 SHA |
| N-04 | 在 `ui/` 中写 SQL、直接发起网络请求或塞入复式算账规则 | `architecture.test.ts`（Phase 0 接入） |
| N-05 | 删掉、放宽或绕过 `architecture.test.ts` 来让自己变绿 | `review`（独立审查直接打回） |
| N-06 | 自行把范围扩到内置语音录音、实时行情、自动报税、V1 云端服务器 | 停下问人 |
| N-07 | 在 AI 提示词或界面里另写一套统计口径，或让大模型心算余额 | `review` + `LedgerDigest` 单一事实源 |
| N-08 | 让 AI 静默入账/删账，或执行半截 JSON 里的写动作 | 单测 AC-15 + `review` |
| N-09 | 未经用户批准直接推送远端或发布新版本 | 停下问人 |

## 7. 文档同步规则

- `PRD.md` 与 `ARCHITECTURE.md` 是唯一真相源；改动日志事件、表结构、旁路文件、能力边界时，**必须在同一个提交/PR 里同步更新对应文档**。
- 被取代的架构决定通过新建 ADR 并将旧 ADR 状态改为「被取代」处理，不在旧文末尾乱追加。

## 8. 完成标准（G1 / G2 DoD）

宣称一个编码任务完成或申请合入前，必须同时满足：
1. 本任务 `Done when` 列出的真实命令退出码为 `0`（附完整 `git rev-parse HEAD` 输出）；
2. 新跨边界代码已加带 `request_id` 的日志并同步更新 `ARCHITECTURE.md` 事件表；
3. 按 `project-essentials` MANDATORY.md 输出 G1/G2 门禁表，本关口全部 MUST 为 `PASS`（附证据）或 `WAIVED`（`docs/WAIVERS.md` 有用户原话）；
4. G2 合入前需完成「三个检查员」各一句（做对了吗 / 安全吗 / 房子图还在吗）并附证据；
5. 涉及 UI 改动时对照 `D:\flowbook-ui-stitch\DESIGN.md` 与对应 `preview.png`，未在真机核实的部分如实标「未核实」。
