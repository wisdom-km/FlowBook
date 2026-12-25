# AGENTS.md — FlowBook

AI 原生离线优先的个人与公司复式记账工作台。Android 首发（Expo / React Native / TypeScript），后续同源延展 iOS 与 V2 PC Web 对账端。

不是内置语音录音工具，不是股票行情/理财社区，不是网银爬虫，不是报税/进销存 ERP，不是密码管理器，V1 不是云同步多账号软件。

本文只做指针。冲突优先级：`用户当场的明确指示 > RULES.md > ARCHITECTURE.md > PRD.md > 聊天记录`。

## 开工前

先读本节「强制项」，再读 [`RULES.md`](RULES.md) 第 6 节（Agent 禁令）和第 8 节（完成标准），然后只按下方路由表打开本任务相关章节。

## 强制项

- **档位**：长期（曳光弹 MVP 分期落地）
- **[D] 存真实用户财务数据**：是（触发红线 R-2、快照、备份恢复、不可静默删改）
- **[P] 面向对外发布与多端演进**：是（V1 单机离线，V2 接云同步/PC Web，底层按 `[P]` 严标准留接口）
- **本档 MUST**：M-01、M-02、M-03、M-04、M-05、M-06、M-07、M-08、M-09、M-10、M-11、M-12、M-13、M-14
- **红线（不可豁免）**：R-1 密钥不进仓库/日志；R-2 无备份不删改真实数据；R-3 不编造测试与门禁证据
- **全量检查命令**：`.\scripts\check.ps1`
- **豁免文件**：[`docs/WAIVERS.md`](docs/WAIVERS.md)（当前无豁免）
- **任一 MUST 不满足，不得说「完成」**。

## 按任务类型读

| 任务类型 | 先读文档与章节 | 对应本机 Agent Skill（Grok CLI 可直接读） |
| --- | --- | --- |
| 搭建脚手架 / 架构护栏 / CI | `docs/exec-plans/phase-0-scaffold-and-guardrails.md`、`ARCHITECTURE.md` 第 3/6/7 节 | `C:\Users\19612\.gemini\config\skills\architecture-guardrails\SKILL.md` |
| 改复式账本 / 多币种 / 公私联动 / 校准 | `PRD.md` 第 6.1 节、`ARCHITECTURE.md` 第 5/9 节 | `C:\Users\19612\.gemini\config\skills\vibe-coding-loop\SKILL.md` |
| 改 AI 对话 / 识票 / PDF 选页 / 排版 | `ARCHITECTURE.md` 第 10 节、`PRD.md` AC-14/AC-15、`docs/exec-plans/phase-7-ai-reply-fix-and-stitch-v2-fidelity.md` | `C:\Users\19612\.agents\skills\llm-chat-harness\SKILL.md` |
| 改移动端界面 / 主题 / 字体 / 图标 | `D:\flowbook-ui-stitch\v2\DESIGN_V2.md`（Phase 6 权威色与结构）、`D:\flowbook-ui-stitch\v2\STITCH_V2_INDEX.md`、`D:\flowbook-ui-stitch\DESIGN.md` | `C:\Users\19612\.gemini\config\skills\stitch-ui\SKILL.md` |
| 改备份 / 快照 / 账单导入 / 日志 | `ARCHITECTURE.md` 第 9.3/11 节、`RULES.md` 第 2 节 | `C:\Users\19612\.gemini\config\skills\project-essentials\SKILL.md` |
| 排查未知故障 / 报错 | 先按 `request_id` 查日志，再读 `ARCHITECTURE.md` 第 11 节 | `C:\Users\19612\.gemini\config\skills\debug-with-logs\SKILL.md` |
| 开工前产品防漏核对 | `docs/new-project-checklist.md`、`docs/adr/` | `C:\Users\19612\.gemini\config\skills\architecture-from-idea\SKILL.md` |
| 审查与合入 | `RULES.md` 第 8 节、`.github/pull_request_template.md` | `C:\Users\19612\.gemini\config\skills\code-review\SKILL.md` |

## 命令

| 命令 | 作用 | 上次实测（日期 / 退出码） |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 按锁文件安装依赖 | 2026-12-25 / Phase 7 真机修复退出码 0（Already up to date，505ms）。同日审查修复是 519ms，首交是 587ms。2026-12-24 也是退出码 0。锁文件含 `expo-local-authentication@58.0.3`、`expo-sharing@58.0.25`、`expo-document-picker@58.0.5`、`expo-font@58.0.12`（均为 MIT） |
| `pnpm test` | 跑 `packages/core` 单测、`architecture.test.ts` 与 `apps/mobile` 契约（含 Phase 7 纯文本回复与 Stitch 布局契约） | 2026-12-25 / Phase 7 真机修复退出码 0（44 test files，181 tests，0 skip；core 25/91，mobile 19/90）。同日审查修复是 44 files / 179 tests（core 25/90，mobile 19/89）。首交是 44 files / 176 tests（core 25/88，mobile 19/88）。Phase 6 规格收口是 42 files / 171 tests（core 24/85，mobile 18/86） |
| `pnpm typecheck` | 全仓 TypeScript 严格类型检查 | 2026-12-24 / 退出码 0（含在同日 `check.ps1` 里） |
| `.\scripts\check.ps1` | 一条命令跑全量门禁（类型+架构+core 单测+手机契约+空catch/密钥扫描） | 2026-12-25 / Phase 7 真机修复退出码 0（44 test files，181 tests，0 skip；core 25/91，mobile 19/90）。密钥扫描通过。同日审查修复是 44 files / 179 tests（core 25/90，mobile 19/89）。首交是 44 files / 176 tests（core 25/88，mobile 19/88）。Phase 6 规格收口是 42 files / 171 tests（core 24/85，mobile 18/86）。更早的故意违规（色值、ui 引用、utils）仍是退出码 1 且文件已删 |
| Android Studio 打开 `D:\FlowBook\apps\mobile\android` | 真机 Debug APK 构建与调试（JDK `D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`，Ninja 1.13.1）。本地安装包复制到 `D:\FlowBook\apk\FlowBook-debug.apk`，不进 Git | 2026-12-24 / 审查修复后 `.\gradlew.bat assembleDebug` 退出码 0（25s）。产物已复制到 `D:\FlowBook\apk\FlowBook-debug.apk`，170095926 字节。根 `.gitignore` 的 `/apk/` 命中。未装真机。Debug 变体不把 JS bundle 打进 APK |
| `.\gradlew.bat assembleRelease` | Phase 7 独立离线 Release APK。工作目录 `apps/mobile/android`，`JAVA_HOME=D:\Andiord\jbr`。只跑 `assembleRelease`。复制到 `D:\FlowBook\apk\流记-release.apk`，不进 Git | 2026-12-25 / Phase 7 真机修复退出码 0（45s，`BUILD SUCCESSFUL`）。`apk/流记-release.apk` 与 `app-release.apk` 都是 83929296 字节。zip 含 `assets/index.android.bundle`（4056704 字节）。`aapt dump badging`：`application-label:'流记'`，包名 `io.github.wisdomkm.flowbook`。同日审查修复是 1m 49s、83921444 字节、bundle 4048852 字节。首交是 51s、83919380 字节、bundle 4046824 字节。Phase 6 规格收口包是 83909904 字节。`git ls-files "*.apk"` 为空，`git check-ignore` 命中根 `.gitignore` 第 25 行 `/apk/`。PR 保持 OPEN，不自行合并 |
| `files/logs/flowbook-YYYY-MM-DD.log` | 手机端脱敏日志（留存 2 天，单日 512 KB 截尾，按 `request_id` 搜索） | 2026-12-24 / `ac16-rolling-logs.test.ts` 与设置页导出契约通过。真机导出未核实 |

关键流程验收证据统一存放在 `docs/evidence/`。

## 禁止摘要

密钥不进仓库/日志/备份包。`core` 不引用 React/RN/Expo/SQLite/网络。`ui` 不写 SQL 或直接发请求。金额严禁浮点运算。禁建 `utils`/`helpers`。单文件 ≤ 400 行。运行时零 WebView 与外网 CDN。细则见 [`RULES.md`](RULES.md)。

## 完成标准与停下问人

完成标准见 [`RULES.md`](RULES.md) 第 8 节。遇到以下情况必须停下问人：规格冲突、扩大范围（如内置语音/行情/报税/云端）、涉及密钥或真实数据删除、需要新增白名单外依赖、需要放宽门禁或推送远端。

## Skills 使用地图

本项目实际调用过的 Skills 与证据见 [`SKILL_MAP.md`](SKILL_MAP.md)。
