# G3 发布门证据：流记 v1.0.0

档位：长期。`[D]` 是。`[P]` 是。本文件是发布准备，不是已经发布。

环境：Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。命令都在 `D:\FlowBook`。Android 构建用 `JAVA_HOME=D:\Andiord\jbr` 与 SDK `D:\DevAndroidSdk`。没有真机点击。

工作树检查：2026-12-26 `.\scripts\check.ps1` 退出码 0。46 test files，188 tests，0 skip（core 26/93，mobile 20/95）。密钥扫描通过。`node scripts/check-release.mjs` 打印「版本发布检查通过：1.0.0」。提交号以合入 PR 前的 `git rev-parse HEAD` 为准；本文件写在该提交里，不能提前写下自己的提交号。

## G3 门禁表

| 编号 | 级别 | 状态 | 证据 |
| --- | --- | --- | --- |
| M-02 | MUST | PASS | README 写了 `pnpm install --frozen-lockfile`、`.\scripts\check.ps1` 和 `assembleRelease`。2026-12-26 这三条都跑过：安装退出码 0（540ms），check 退出码 0，Gradle 退出码 0（`BUILD SUCCESSFUL in 1m 50s`） |
| M-09 | MUST | PASS | `pnpm-lock.yaml` 已在库内，本切片没有改它。CI 仍是 `pnpm install --frozen-lockfile`。`.github/dependabot.yml` 对 `/` 的 npm 与 github-actions 都是 weekly。`pnpm audit --prod` 退出码 1，见下一节。没有把漏洞说成 0 |
| M-10 | MUST | FAIL | 8 条里第 5 条仍是 FAIL。本地频次守卫已接到对话和识图，服务商费用上限没有在任何后台核实。探活按钮也不走配额 |
| M-11 | MUST | FAIL | CI 已跑 `v0 -> v1 -> v2 -> v1 -> v2`，账本行还在。真机 `.flowbook` 导出、改动、恢复没有做。事实：待真机实操 |
| M-13 | MUST | FAIL | 版本源、CHANGELOG 和 README 回滚步骤已写。`git tag v1.0.0` 与 GitHub Release 没有做。事实：待合入后打 Tag |
| M-14 | MUST | PASS | 没有自有服务端，健康检查不适用。客户端 `installGlobalErrorCapture` 由单测故意触发，见下方样例。真机 Logcat 未核实 |
| M-15 | SHOULD | FAIL | 对比度、大字号和真机朗读没有测。事实：未核实 |

结论：未满足（M-10、M-11、M-13）。M-15 是 SHOULD。不说发布完成，不打 tag，不发 Release。

## M-10 八条

| # | 状态 | 证据 |
| --- | --- | --- |
| 1 校验不只在界面 | PASS | 金额、账本和助手规则仍在 `packages/core`。界面收到 `Result` 和人话。本切片没有把规则搬进 UI |
| 2 默认拒绝 | PASS | 既有 `authorizeWorkspace` 仍拒绝会计读个人账本。本切片没有放宽它 |
| 3 参数化 SQL | PASS | 迁移回退测试用 `?` 占位写入工作区和审计行。`SCHEMA_V2_DOWN` 只有固定的 DROP，没有拼接用户文本 |
| 4 密钥不进仓库 | PASS | 2026-12-26 密钥扫描通过。Release 签名密码只读环境变量 `FLOWBOOK_RELEASE_STORE_PASSWORD` 与 `FLOWBOOK_RELEASE_KEY_PASSWORD`，仓库里没有这些值。未设置 `FLOWBOOK_RELEASE_STORE_FILE` 时仍用原有调试签名 |
| 5 限流和费用上限 | FAIL | `createAiRateLimiter` 默认每分钟 20 次、本地自然日 200 次。`phase8RateLimiter.test.ts` 2 条通过。对话和识图被拦时 `phase8ReleaseReadiness.test.ts` 断言网络调用次数为 0，并记下 `ai_request_rate_limited`。设置页有「建议同时在 API 服务商后台设置消费上限」。服务商后台没有打开，费用上限未核实。`testModelConnection` 不走这个配额 |
| 6 模型输出不可信 | PASS | 本切片没有新增 `eval`、SQL 拼接或按模型正文写文件。既有编排仍不执行半截 JSON |
| 7 登录和加密用成熟方案 | PASS | 生物识别仍是 `expo-local-authentication`，密钥仍是 `expo-secure-store`。没有新的自写加密 |
| 8 错误不泄露内部信息 | PASS | `rate_limited` 的人话是「AI 调用过于频繁或已达今日保护上限，请稍后再试，并建议在服务商后台设置费用上限。」全局捕获只记 `error_code`，不记异常消息 |

### OWASP ASVS L1 自查

没有逐条对照 ASVS 的全部 L1 要求。抽查只覆盖本仓库能用命令看到的部分。完整 L1 记为未核实，不写成通过。

| 主题 | 状态 | 证据 |
| --- | --- | --- |
| 访问控制 | PASS | 会计读个人账本的拒绝仍在核心。本切片没有新的跨账本入口 |
| 输入与注入 | PASS | 新增 SQL 使用占位符或固定 DROP。密钥扫描通过 |
| 加密与密钥 | PASS | 没有新的自写密码学。外部 keystore 密码不进 Git |
| 错误与日志 | PASS | 新日志事件字段见 `ARCHITECTURE.md` 第 11 节。单测确认异常消息和 `zz-apikey` 不在落盘行里 |
| 通信 | FAIL | 模型请求仍由用户自备的 HTTPS 接入点发出。本切片没有审查证书绑定或服务端配置。事实：未核实 |
| 配置与依赖 | FAIL | `pnpm audit --prod` 退出码 1，11 条传递依赖仍在。Dependabot 已配置，还没有合并任何更新 |

## M-09 审计与可达性

`pnpm audit --prod` 2026-12-26 退出码 1。输出是 11 vulnerabilities found，Severity: 9 moderate | 2 high。11 条都是传递依赖，路径只有三条：

| 包 | 条数 | 路径 | 可达性 |
| --- | --- | --- | --- |
| domutils | 2 high，4 moderate | `apps/mobile > react-native-svg > css-select > domutils` | 仓库源码没有 `SvgXml`、`css-select`、`domutils` 或 `css-what` 的直接调用。图标来自 `lucide-react-native` 的本地组件，票据是图片字节，不把用户文本交给 CSS 选择器。深层文档造成的 CPU 或栈问题，要先有一份不可信的 SVG/CSS 文档。当前产品路径没有这条输入。代码仍随 `react-native-svg` 打进安装包 |
| css-what | 3 moderate | `apps/mobile > react-native-svg > css-select > css-what` | 同上。没有用户可控的选择器文本 |
| minimatch | 2 moderate | `apps/mobile > expo > @expo/fingerprint > minimatch` | `@expo/fingerprint` 在开发和打包时给工程文件做指纹，不在用户记账的请求路径上。攻击面是构建机上的工程文件，不是已安装应用里的一笔记账 |

没有运行 `pnpm audit fix --force`，也没有为了消掉这 11 条而升级依赖。

## M-11 数据

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 包魔数 | PASS | `hasZipMagic` 认 `PK` 加本地文件头 `03 04` 或空档尾 `05 06`，不认扩展名。既有 `ac17-backup-sidecar.test.ts` 仍通过 |
| 恢复前快照 | PASS | `flowbookRestore.ts` 在替换活库前把当前库写入 `before-restore-*.db`。本切片没有改这段 |
| 旁路三问 | PASS | 会话文件名用账本 id，显示名不进文件名。`.flowbook` 拒绝 `sessions.json` 和 `chat-sessions-*.json`。读到坏 JSON 时改名为 `.bad` 并记 `sidecar_json_unreadable`。三问都是「是」 |
| 保留与删除 | PASS | 诊断日志保留今天和昨天，单日 512 KB 后截成最近 256 KB。审计行有 V2 触发器，禁止改和删；回退到 V1 会去掉触发器，行还在。用户在应用里一键擦除全部账本的流程，本切片没有重测 |
| 迁移回退 | PASS | `phase8ReleaseReadiness.test.ts`：`v0 -> v1 -> v2 -> v1 -> v2`。工作区名 `kept` 和一条 `audit_logs` 在回退后仍在。索引和两条触发器在 V1 时消失，再升级后索引回来。退回 0 抛出「没有 down」 |
| 真机恢复演练 | FAIL | 事实：待真机实操。没有人在手机上导出 `.flowbook`、改包、再恢复 |

## M-13

单一版本源是根 `package.json` 的 `1.0.0`。`packages/core/package.json`、`apps/mobile/package.json`、`apps/mobile/app.json` 的 `expo.version`、`build.gradle` 的 `versionName`、`APP_VERSION` 都是 `1.0.0`。`versionCode` 是 2。`CHANGELOG.md` 有 `## [1.0.0] - 2026-12-25`。README 有「版本回滚步骤」。

`git tag v1.0.0` 与 GitHub Release：事实：待合入后打 Tag。状态 FAIL。

## M-14 样例

没有服务端，没有 `/health`。

单测 `records a sanitized js_unhandled_error that can be found by request id` 在 2026-12-26 的 `pnpm test` 里通过。它用 `RollingFileLogger` 的时钟 `2026-12-25T09:00:00.000Z`，抛出的消息是 `zz-apikey amt-4242`。断言导出文本含有这些片段，且不含消息原文：

`js_unhandled_error`、`err-phase8`、`version=1.0.0`、`platform=android`、`error_code=Error`、`fatal=true`。

按 `LogLine.format` 的拼接，对应行是：

`2026-12-25T09:00:00.000Z | ERROR | js_unhandled_error | err-phase8 | mobile.app | version=1.0.0 platform=android error_code=Error fatal=true`

这行来自测试断言和格式函数，不是手机 Logcat。单独用 Node 直接加载 TypeScript 源文件失败（`ERR_MODULE_NOT_FOUND`，core 的无扩展名导入），没有另造一条日志。

## M-15 WCAG 基础项

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 名称 | PASS | 首页发送、侧栏和手动记账按钮有 `accessibilityLabel`。本切片没有把这些标签去掉 |
| 触控尺寸 | PASS | 发送按钮样式仍是 44×44。加号仍用 `MIN_TOUCH_TARGET` |
| 对比度 | FAIL | 没有在真机或对比度工具里量过 `theme.primary` 与 `theme.wash`。事实：未核实 |
| 键盘 | FAIL | 源码有 `returnKeyType="send"` 和原生 IME inset。没有人在真机上看输入框是否还被键盘挡住。事实：待真机实操 |
| 语言 | FAIL | 界面文案是中文。没有逐屏核对系统朗读语言。事实：未核实 |

## 安装包

`D:\FlowBook\apk\流记-v1.0.0-release.apk` 与 `D:\FlowBook\apk\流记-release.apk` 都是 83934436 字节。SHA-256 `D7EAF7EF36F4BBED33FAE0DCF8CC5A604EAEF0222106F391BE09BAC09A264B4C`。`git ls-files "*.apk"` 为空。真机安装未做。
