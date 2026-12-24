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
| 改 AI 对话 / 识票 / PDF 选页 / 排版 | `ARCHITECTURE.md` 第 10 节、`PRD.md` AC-14/AC-15 | `C:\Users\19612\.agents\skills\llm-chat-harness\SKILL.md` |
| 改移动端界面 / 主题 / 字体 / 图标 | `D:\flowbook-ui-stitch\v2\DESIGN_V2.md`（Phase 6 权威色与结构）、`D:\flowbook-ui-stitch\v2\STITCH_V2_INDEX.md`、`D:\flowbook-ui-stitch\DESIGN.md` | `C:\Users\19612\.gemini\config\skills\stitch-ui\SKILL.md` |
| 改备份 / 快照 / 账单导入 / 日志 | `ARCHITECTURE.md` 第 9.3/11 节、`RULES.md` 第 2 节 | `C:\Users\19612\.gemini\config\skills\project-essentials\SKILL.md` |
| 排查未知故障 / 报错 | 先按 `request_id` 查日志，再读 `ARCHITECTURE.md` 第 11 节 | `C:\Users\19612\.gemini\config\skills\debug-with-logs\SKILL.md` |
| 开工前产品防漏核对 | `docs/new-project-checklist.md`、`docs/adr/` | `C:\Users\19612\.gemini\config\skills\architecture-from-idea\SKILL.md` |
| 审查与合入 | `RULES.md` 第 8 节、`.github/pull_request_template.md` | `C:\Users\19612\.gemini\config\skills\code-review\SKILL.md` |

## 命令

| 命令 | 作用 | 上次实测（日期 / 退出码） |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 按锁文件安装依赖 | 2026-12-24 / 退出码 0（Already up to date）。锁文件新增 `expo-local-authentication@58.0.3`、`expo-sharing@58.0.25`、`expo-document-picker@58.0.5`、`expo-font@58.0.12`（均为 MIT） |
| `pnpm test` | 跑 `packages/core` 单测、`architecture.test.ts` 与 `apps/mobile` 契约（SQLite、导入、备份、日志、AI 网关、汇率、状态、核心 5 屏、日常 7 屏、工具与冷启动 6 屏、会计包与生物识别、Phase 5A 真机交互、Phase 6 UI v2 / 主题 / 外币校准，以及 Phase 6 审查修复） | 2026-12-25 / 规格收口后再跑退出码 0（42 test files，171 tests，0 skip；core 24/85，mobile 18/86）。审查修复时已是该计数。审查修复前为 41 files / 166 tests（mobile 17/81）。Phase 5A 曾为 40 files / 161 tests（mobile 16/76） |
| `pnpm typecheck` | 全仓 TypeScript 严格类型检查 | 2026-12-24 / 退出码 0（含在同日 `check.ps1` 里） |
| `.\scripts\check.ps1` | 一条命令跑全量门禁（类型+架构+core 单测+手机契约+空catch/密钥扫描） | 2026-12-25 / 规格收口后再跑退出码 0（42 test files，171 tests，0 skip；core 24/85，mobile 18/86）。审查修复时已是该计数。审查修复前为 41 files / 166 tests（mobile 17/81）。2026-12-24 `apps/mobile/src/ui/tmpStyleBan.tsx` 色值门禁退出码 1（已删除）。2026-12-23 Phase 0 的 `apps/mobile/src/adapters/tmpUiImport.ts` 引用 ui 被拒，退出码 1（已删除）。同日 `packages/core/src/utils/tmp.ts` 故意违规退出码 1（已删除） |
| Android Studio 打开 `D:\FlowBook\apps\mobile\android` | 真机 Debug APK 构建与调试（JDK `D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`，Ninja 1.13.1）。本地安装包复制到 `D:\FlowBook\apk\FlowBook-debug.apk`，不进 Git | 2026-12-24 / 审查修复后 `.\gradlew.bat assembleDebug` 退出码 0（25s）。产物已复制到 `D:\FlowBook\apk\FlowBook-debug.apk`，170095926 字节。根 `.gitignore` 的 `/apk/` 命中。未装真机。Debug 变体不把 JS bundle 打进 APK |
| `.\gradlew.bat assembleRelease` | Phase 6 独立离线 Release APK。工作目录 `apps/mobile/android`，`JAVA_HOME=D:\Andiord\jbr`。复制到 `D:\FlowBook\apk\流记-release.apk`，不进 Git | 2026-12-25 / 规格收口后退出码 0（52s）。`apk/流记-release.apk` 83909904 字节。包内有 `assets/index.android.bundle`，`resources.arsc` 含 `ic_liuqi_fg`、`ic_liuqi_bg` 与「流记」。`aapt dump badging` 的 `application-label` 为「流记」，包名仍是 `io.github.wisdomkm.flowbook`。审查修复包是 83909900 字节，再早是 83906220 字节。`git ls-files "*.apk"` 为空，`git check-ignore` 命中根 `.gitignore` 第 25 行 `/apk/`。用户书面批准在远端 `check` 变绿后普通合并 PR #12 |
| `files/logs/flowbook-YYYY-MM-DD.log` | 手机端脱敏日志（留存 2 天，单日 512 KB 截尾，按 `request_id` 搜索） | 2026-12-24 / `ac16-rolling-logs.test.ts` 与设置页导出契约通过。真机导出未核实 |

关键流程验收证据统一存放在 `docs/evidence/`。

## 禁止摘要

密钥不进仓库/日志/备份包。`core` 不引用 React/RN/Expo/SQLite/网络。`ui` 不写 SQL 或直接发请求。金额严禁浮点运算。禁建 `utils`/`helpers`。单文件 ≤ 400 行。运行时零 WebView 与外网 CDN。细则见 [`RULES.md`](RULES.md)。

## 完成标准与停下问人

完成标准见 [`RULES.md`](RULES.md) 第 8 节。遇到以下情况必须停下问人：规格冲突、扩大范围（如内置语音/行情/报税/云端）、涉及密钥或真实数据删除、需要新增白名单外依赖、需要放宽门禁或推送远端。

## Skills 使用地图

本项目实际调用过的 Skills 与证据见 [`SKILL_MAP.md`](SKILL_MAP.md)。
