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
- **豁免文件**：[`docs/WAIVERS.md`](docs/WAIVERS.md)（W-001，M-09，2026-12-26）
- **任一 MUST 不满足，不得说「完成」**。

## 按任务类型读

| 任务类型 | 先读文档与章节 | 对应本机 Agent Skill（Grok CLI 可直接读） |
| --- | --- | --- |
| 搭建脚手架 / 架构护栏 / CI | `docs/exec-plans/phase-0-scaffold-and-guardrails.md`、`ARCHITECTURE.md` 第 3/6/7 节 | `C:\Users\19612\.gemini\config\skills\architecture-guardrails\SKILL.md` |
| 改复式账本 / 多币种 / 公私联动 / 校准 | `PRD.md` 第 6.1 节、`ARCHITECTURE.md` 第 5/9 节 | `C:\Users\19612\.gemini\config\skills\vibe-coding-loop\SKILL.md` |
| 改 AI 对话 / 识票 / PDF 选页 / 排版 | `docs/exec-plans/phase-14-bubble-overflow-and-wechat-attach-tray.md`、`docs/exec-plans/phase-13-send-scroll-and-quarter-bar.md`、`docs/exec-plans/phase-12-ai-bubble-and-alipay-date-picker.md`、`ARCHITECTURE.md` 第 10 节、`PRD.md` AC-14/AC-15、`docs/exec-plans/phase-10-ai-speed-scroll-range-and-dock.md`、`docs/exec-plans/phase-7-ai-reply-fix-and-stitch-v2-fidelity.md` | `C:\Users\19612\.agents\skills\llm-chat-harness\SKILL.md` |
| 改移动端界面 / 主题 / 字体 / 图标 | `docs/exec-plans/phase-13-send-scroll-and-quarter-bar.md`、`docs/exec-plans/phase-12-ai-bubble-and-alipay-date-picker.md`、`docs/exec-plans/phase-11-apple-settings-ui.md`、`D:\flowbook-ui-stitch\v2\DESIGN_V2.md`（Phase 6 权威色与结构）、`D:\flowbook-ui-stitch\v2\STITCH_V2_INDEX.md`、`D:\flowbook-ui-stitch\DESIGN.md` | `C:\Users\19612\.gemini\config\skills\stitch-ui\SKILL.md` |
| 改备份 / 快照 / 账单导入 / 日志 | `ARCHITECTURE.md` 第 9.3/11 节、`RULES.md` 第 2 节 | `C:\Users\19612\.gemini\config\skills\project-essentials\SKILL.md` |
| 排查未知故障 / 报错 | 先按 `request_id` 查日志，再读 `ARCHITECTURE.md` 第 11 节 | `C:\Users\19612\.gemini\config\skills\debug-with-logs\SKILL.md` |
| 开工前产品防漏核对 | `docs/new-project-checklist.md`、`docs/adr/` | `C:\Users\19612\.gemini\config\skills\architecture-from-idea\SKILL.md` |
| 审查与合入 | `RULES.md` 第 8 节、`.github/pull_request_template.md` | `C:\Users\19612\.gemini\config\skills\code-review\SKILL.md` |

## 命令

| 命令 | 作用 | 上次实测（日期 / 退出码） |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 按锁文件安装依赖 | 2026-12-26 / Phase 14 文档写入前退出码 0（Already up to date，516ms）。锁文件新增直接依赖 `expo-image-picker@58.0.10`。写入计数后的检查没有重装。Phase 13 收口退出码 0（Already up to date，506ms）。锁文件未新增包。Phase 13 初版退出码 0（Already up to date，548ms）。锁文件未新增包。Phase 12 审查修复退出码 0（Already up to date，527ms）。锁文件未新增包。Phase 12 初版是 510ms。Phase 11 是 563ms。锁文件未新增包。Phase 10 审查收口是 538ms。Phase 10 初版是 804ms。Phase 9 审查修复是 517ms。Phase 9 初版同日是 518ms。Phase 8 审查修复后是 553ms。审查前是 540ms。Phase 7 真机修复是 505ms。锁文件未新增包 |
| `pnpm test` | 跑 `packages/core` 单测、`architecture.test.ts` 与 `apps/mobile` 契约 | 2026-12-26 / Phase 14 写入计数后再跑退出码 0，测试数不变（55 test files，222 tests，0 skip；core 29/104，mobile 26/118）。Phase 13 收口将贴底改成量高后只 `scrollTo`、未量高才 `scrollToEnd`，并在切换会话时清掉内容高度和定时器。收口后退出码 0（54 test files，218 tests，0 skip；core 29/104，mobile 25/114）。Phase 13 初版退出码 0（54 test files，218 tests，0 skip；core 29/104，mobile 25/114）。Phase 12 审查修复退出码 0（53 test files，216 tests，0 skip；core 29/104，mobile 24/112）。Phase 12 初版是 53 files / 215 tests（core 29/103，mobile 24/112）。Phase 11 是 51 files / 212 tests（core 28/102，mobile 23/110）。Phase 10 审查收口是 50 files / 210 tests（core 28/102，mobile 22/108）。Phase 10 初版是 50 files / 209 tests（core 28/101，mobile 22/108）。Phase 9 审查修复是 48 files / 202 tests（core 27/98，mobile 21/104）。Phase 9 初版是 48 files / 199 tests（core 27/96，mobile 21/103）。Phase 8 审查修复后是 46 files / 191 tests（core 26/93，mobile 20/98）。审查前是 46 files / 188 tests（mobile 20/95）。Phase 7 真机修复是 44 files / 181 tests（core 25/91，mobile 19/90） |
| `pnpm typecheck` | 全仓 TypeScript 严格类型检查 | 2026-12-26 / Phase 14 写入计数后的第二次 `check.ps1` 含 typecheck，退出码 0。文档写入前的第一次同样退出码 0。Phase 13 收口含在同日第二次 `check.ps1` 里，退出码 0。Phase 13 初版含在同日 `check.ps1` 里，退出码 0。Phase 12 审查修复含在同日 `check.ps1` 里，退出码 0。Phase 12 初版同样含在同日检查里，退出码 0。Phase 11 同样含在同日检查里，退出码 0。Phase 10 含在同日 `check.ps1` 里，退出码 0。Phase 9 同样含在同日检查里，退出码 0。Phase 8 第一次全量检查曾因 `globalErrorCapture.ts` 的可选调用退出码 2，收窄函数引用后移动端 typecheck 退出码 0 |
| `.\scripts\check.ps1` | 一条命令跑全量门禁（类型 + 测试 + 密钥扫描 + `node scripts/check-release.mjs`） | 2026-12-26 / Phase 14 文档写入前退出码 0（55 test files，222 tests，0 skip；core 29/104，mobile 26/118）。密钥扫描通过。版本发布检查通过：1.0.0。写入本段计数后再跑，退出码 0，测试数不变。安装包数字是这次通过之后写入的，没有再跑第三次检查。Phase 13 收口第一次因契约切片退出码 1，只改切片后再跑退出码 0（54 test files，218 tests，0 skip；core 29/104，mobile 25/114）。密钥扫描通过。版本发布检查通过：1.0.0。安装包数字是这次通过之后写入的。Phase 13 初版文档写入前退出码 0（54 test files，218 tests，0 skip；core 29/104，mobile 25/114）。密钥扫描通过。版本发布检查通过：1.0.0。写入本段计数后再次执行，退出码 0，测试数不变（54 test files，218 tests，0 skip；core 29/104，mobile 25/114）。Phase 12 审查修复文档写入前退出码 0（53 test files，216 tests，0 skip；core 29/104，mobile 24/112）。密钥扫描通过。版本发布检查通过：1.0.0。写入本段计数后再次执行，退出码 0，测试数不变。Phase 12 初版文档写入前是 53 files / 215 tests（core 29/103，mobile 24/112），写入后再次执行退出码 0，测试数不变。Phase 11 文档写入前是 51 files / 212 tests（core 28/102，mobile 23/110）。密钥扫描通过。版本发布检查通过：1.0.0。写入本段计数后再次执行，退出码 0，测试数不变。Phase 10 审查收口是 50 files / 210 tests（core 28/102，mobile 22/108）。Phase 10 初版是 50 files / 209 tests（core 28/101，mobile 22/108）。Phase 9 审查修复文档写入前是 48 files / 202 tests（core 27/98，mobile 21/104）。Phase 9 初版文档写入后是 48 files / 199 tests（core 27/96，mobile 21/103）。Phase 8 审查修复后是 46 files / 191 tests（core 26/93，mobile 20/98）。审查前是 46 files / 188 tests。Phase 7 真机修复是 44 files / 181 tests（core 25/91，mobile 19/90） |
| Android Studio 打开 `D:\FlowBook\apps\mobile\android` | 真机 Debug APK 构建与调试（JDK `D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`，Ninja 1.13.1）。本地安装包复制到 `D:\FlowBook\apk\FlowBook-debug.apk`，不进 Git | 2026-12-24 / 审查修复后 `.\gradlew.bat assembleDebug` 退出码 0（25s）。产物已复制到 `D:\FlowBook\apk\FlowBook-debug.apk`，170095926 字节。根 `.gitignore` 的 `/apk/` 命中。未装真机。Debug 变体不把 JS bundle 打进 APK |
| `.\gradlew.bat assembleRelease` | v1.0.0 离线 Release APK。工作目录 `apps/mobile/android`，`JAVA_HOME=D:\Andiord\jbr`。复制到 `D:\FlowBook\apk\流记-v1.0.0-release.apk` 和 `D:\FlowBook\apk\流记-release.apk`，不进 Git。未设置 `FLOWBOOK_RELEASE_STORE_FILE` 时仍用调试签名。路径已设置但密码或别名为空时构建失败 | 2026-12-26 / Phase 14 退出码 0（`BUILD SUCCESSFUL in 2m 46s`）。383 actionable tasks：58 executed，325 up-to-date。Android Bundled 12094ms，3193 modules。两份安装包和 `app-release.apk` 都是 84240201 字节。SHA-256 `6F690AE4F61D5910EFEF38F2D1103B45DCB2D328876FBC191BD88215A20F9341`。zip 含 `assets/index.android.bundle`（4140924 字节）。`aapt dump badging`：`versionCode='2'`，`versionName='1.0.0'`，`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'`，含 `android.permission.CAMERA`。`git ls-files "*.apk"` 为空。不打 tag，不发 Release。Phase 13 收口退出码 0（`BUILD SUCCESSFUL in 45s`）。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 10011ms，3181 modules。两份安装包和 `app-release.apk` 都是 83979185 字节。SHA-256 `5CD461604A632002F0158D1D02E60C8063E85BC31F41846DFCA77CFC710EE710`。zip 含 `assets/index.android.bundle`（4105428 字节）。`aapt dump badging`：`versionCode='2'`，`versionName='1.0.0'`，`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'`。`git ls-files "*.apk"` 为空。不打 tag，不发 Release。Phase 13 初版退出码 0（`BUILD SUCCESSFUL in 47s`）。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 10829ms，3181 modules。两份安装包和 `app-release.apk` 都是 83978817 字节。SHA-256 `27E7763E147A9ACDB91C4FD1835946DCC35FAE8DD03B3AB2554A5B8B7BD8E068`。zip 含 `assets/index.android.bundle`（4105060 字节）。`aapt dump badging`：`versionCode='2'`，`versionName='1.0.0'`，`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'`。`git ls-files "*.apk"` 为空。不打 tag，不发 Release。Phase 12 审查修复退出码 0（`BUILD SUCCESSFUL in 45s`）。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 9788ms，3181 modules。两份安装包和 `app-release.apk` 都是 83977809 字节。SHA-256 `5E3B99D4700B6683CDDDC31F7FD3F3B3797A26AE21B07162ED297FD179D4DE00`。zip 含 `assets/index.android.bundle`（4104052 字节）。Phase 12 初版是 `BUILD SUCCESSFUL in 45s`，83977133 字节，SHA-256 `818F1767090B7E3BF8C84DDD5C3F47C9A27104EBB7FA915773CAD1DA050149BF`，bundle 4103376。Phase 11 是 `BUILD SUCCESSFUL in 47s`，83970905 字节，SHA-256 `A781A3D66438393986A1BF393EC8DD0BA257C61F87C30F818548B5E067F9C2F3`，bundle 4097148。`aapt dump badging`：`versionCode='2'`，`versionName='1.0.0'`，`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'`。`git ls-files "*.apk"` 为空。不打 tag，不发 Release。Phase 10 是 `BUILD SUCCESSFUL in 53s`，83969437 字节，SHA-256 `78737AF2F4413A0EE0C95CB5E36DD974FD4B8DAEF00C433CC26AB8BCB2B09881`，bundle 4095680。Phase 9 审查修复是 `BUILD SUCCESSFUL in 1m 43s`，83956437 字节，SHA-256 `DDF5CB2F504CDF9434EC38C463C39712A5B7EB1F30B169EDB66AB5CA8F173F57`。zip 含 `assets/index.android.bundle`（4082680 字节）。`aapt dump badging`：`versionCode='2'`，`versionName='1.0.0'`，`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'`。`git ls-files "*.apk"` 为空。Phase 9 初版包是 83953892 字节，SHA-256 `BDDFA132026382FDB368A7C8C1FEFF5BD07EF9CBEEAEE8218D2D828B783B308E`。Phase 8 审查修复后的包是 83936576 字节。审查前的包是 83934436 字节。Phase 7 真机修复包是 83929296 字节。PR #18 保持 OPEN，不打 tag，不发 Release |
| `files/logs/flowbook-YYYY-MM-DD.log` | 手机端脱敏日志（留存 2 天，单日 512 KB 截尾，按 `request_id` 搜索） | 2026-12-24 / `ac16-rolling-logs.test.ts` 与设置页导出契约通过。真机导出未核实 |

关键流程验收证据统一存放在 `docs/evidence/`。

## 禁止摘要

密钥不进仓库/日志/备份包。`core` 不引用 React/RN/Expo/SQLite/网络。`ui` 不写 SQL 或直接发请求。金额严禁浮点运算。禁建 `utils`/`helpers`。单文件 ≤ 400 行。运行时零 WebView 与外网 CDN。细则见 [`RULES.md`](RULES.md)。

## 完成标准与停下问人

完成标准见 [`RULES.md`](RULES.md) 第 8 节。遇到以下情况必须停下问人：规格冲突、扩大范围（如内置语音/行情/报税/云端）、涉及密钥或真实数据删除、需要新增白名单外依赖、需要放宽门禁或推送远端。

## Skills 使用地图

本项目实际调用过的 Skills 与证据见 [`SKILL_MAP.md`](SKILL_MAP.md)。
