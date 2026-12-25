# G3 发布门证据：流记 v1.0.0

档位：长期。`[D]` 是。`[P]` 是。

这是**发布前预检记录（未合入 main）**。PR #14 仍是 OPEN。没有最终合入提交号，没有 git tag，没有 GitHub Release。按 MANDATORY.md 第 4 节和第 6 节，PASS 必须对得上当前完整提交号、环境、真实流程、结果和证据位置。本文件写在即将提交的改动里，不能提前写下包含它自己的提交号，更没有合入 main 之后的提交号。缺这枚提交号，或还没有真机实测的项，状态都是 FAIL。证据栏分开写「自动化实跑已通过」和「真机与合入后待核实」。不提前标 PASS。

环境：Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。命令都在 `D:\FlowBook`。Android 构建用 `JAVA_HOME=D:\Andiord\jbr` 与 SDK `D:\DevAndroidSdk`。没有真机点击。

## G3 门禁表（发布前预检记录，未合入 main）

| 编号 | 级别 | 状态 | 证据 |
| --- | --- | --- | --- |
| M-02 | MUST | FAIL | 自动化实跑已通过：2026-12-26 审查修复后 `pnpm install --frozen-lockfile` 退出码 0（553ms），`.\scripts\check.ps1` 退出码 0（46 files，191 tests，0 skip），`assembleRelease` 退出码 0（`BUILD SUCCESSFUL in 52s`）。真机与合入后待核实：最新 HEAD 的必选检查，以及合入 main 的最终 SHA，本预检还没有 |
| M-09 | MUST | FAIL | 自动化实跑已通过：锁文件仍在库内，本修复没有改它。Dependabot 含 `package-ecosystem: npm` 与 `package-ecosystem: github-actions`。`pnpm audit --prod` 的最近一次是基线 `5751457b967d660ac69fd17b4e3bc9a8e0b2bdfc` 上的 2026-12-26 运行，退出码 1，11 条（9 moderate，2 high）。本修复没有重跑审计。真机与合入后待核实：合入 main 的最终 SHA 上还没有新的审计 |
| M-10 | MUST | FAIL | 8 条里第 5 条仍是 FAIL。本地频次守卫已接到对话和识图，并且全应用共用一份计数。服务商费用上限没有在任何后台核实。探活不走配额 |
| M-11 | MUST | FAIL | 自动化实跑已通过：`phase8ReleaseReadiness.test.ts` 跑了 `v0 -> v1 -> v2 -> v1 -> v2`，账本行还在。真机与合入后待核实：真机 `.flowbook` 导出、改动、恢复没有做。事实：待真机实操 |
| M-13 | MUST | FAIL | 版本源、CHANGELOG 和 README 回滚步骤已写。`git tag v1.0.0` 与 GitHub Release 没有做。事实：待合入后打 Tag |
| M-14 | MUST | FAIL | 自动化实跑已通过：没有自有服务端，健康检查不适用。单测导出的脱敏行见下方。真机与合入后待核实：真机 Logcat 未核实，合入 main 的最终 SHA 也还没有。不把单测写成发布 PASS |
| M-15 | SHOULD | FAIL | 对比度、大字号和真机朗读没有测。事实：未核实 |

结论：未满足（M-02、M-09、M-10、M-11、M-13、M-14）。M-15 是 SHOULD。不说发布完成，不打 tag，不发 Release。

## M-10 八条

本表同样是发布前预检。自动化覆盖过的行为写在证据里，状态不标 PASS。

| # | 状态 | 证据 |
| --- | --- | --- |
| 1 校验不只在界面 | FAIL | 自动化实跑已通过：金额、账本和助手规则仍在 `packages/core`。界面收到 `Result` 和人话。本切片没有把规则搬进 UI。真机与合入后待核实 |
| 2 默认拒绝 | FAIL | 自动化实跑已通过：既有 `authorizeWorkspace` 仍拒绝会计读个人账本。本切片没有放宽它。真机与合入后待核实 |
| 3 参数化 SQL | FAIL | 自动化实跑已通过：迁移回退测试用 `?` 占位写入工作区和审计行。`SCHEMA_V2_DOWN` 只有固定的 DROP。真机与合入后待核实 |
| 4 密钥不进仓库 | FAIL | 自动化实跑已通过：2026-12-26 审查修复后密钥扫描通过。Release 口令只读环境变量。未设置 `FLOWBOOK_RELEASE_STORE_FILE` 时仍用调试签名；路径已设置但其余三项有空则构建失败。真机与合入后待核实 |
| 5 限流和费用上限 | FAIL | 自动化实跑已通过：`createAiRateLimiter` 默认每分钟 20 次、本地自然日 200 次。`createAppGraph` 只调用一次，重连后的网关沿用同一份计数。配额用尽后 `testModelConnection` 仍会发网络。对话和识图被拦时不发网络，并记下 `ai_request_rate_limited`。设置页有「建议同时在 API 服务商后台设置消费上限」。服务商后台没有打开，费用上限未核实 |
| 6 模型输出不可信 | FAIL | 自动化实跑已通过：本切片没有新增 `eval`、SQL 拼接或按模型正文写文件。真机与合入后待核实 |
| 7 登录和加密用成熟方案 | FAIL | 自动化实跑已通过：生物识别仍是 `expo-local-authentication`，密钥仍是 `expo-secure-store`。没有新的自写加密。真机与合入后待核实 |
| 8 错误不泄露内部信息 | FAIL | 自动化实跑已通过：`rate_limited` 的人话是「AI 调用过于频繁或已达今日保护上限，请稍后再试，并建议在服务商后台设置费用上限。」全局捕获只记 `error_code`。真机 Logcat 未核实 |

### OWASP ASVS L1 自查

没有逐条对照 ASVS 的全部 L1 要求。抽查只覆盖本仓库能用命令看到的部分。完整 L1 记为未核实。下表不把抽查标成 PASS。

| 主题 | 状态 | 证据 |
| --- | --- | --- |
| 访问控制 | FAIL | 自动化实跑已通过：会计读个人账本的拒绝仍在核心。真机与合入后待核实 |
| 输入与注入 | FAIL | 自动化实跑已通过：新增 SQL 使用占位符或固定 DROP。密钥扫描通过。真机与合入后待核实 |
| 加密与密钥 | FAIL | 自动化实跑已通过：没有新的自写密码学。外部 keystore 密码不进 Git。真机与合入后待核实 |
| 错误与日志 | FAIL | 自动化实跑已通过：新日志事件字段见 `ARCHITECTURE.md` 第 11 节。单测确认异常消息和 `zz-apikey` 不在导出的落盘行里。真机 Logcat 未核实 |
| 通信 | FAIL | 模型请求仍由用户自备的 HTTPS 接入点发出。本切片没有审查证书绑定或服务端配置。事实：未核实 |
| 配置与依赖 | FAIL | `pnpm audit --prod` 在基线 `5751457` 上退出码 1，11 条传递依赖仍在。Dependabot 已配置，还没有合并任何更新 |

## M-09 审计与可达性

`pnpm audit --prod` 最近一次是 2026-12-26、提交 `5751457b967d660ac69fd17b4e3bc9a8e0b2bdfc`，退出码 1。输出是 11 vulnerabilities found，Severity: 9 moderate | 2 high。审查修复没有改 `pnpm-lock.yaml`，也没有重跑这条命令。11 条都是传递依赖，路径只有三条：

| 包 | 条数 | 路径 | 可达性 |
| --- | --- | --- | --- |
| domutils | 2 high，4 moderate | `apps/mobile > react-native-svg > css-select > domutils` | 仓库源码没有 `SvgXml`、`css-select`、`domutils` 或 `css-what` 的直接调用。图标来自 `lucide-react-native` 的本地组件，票据是图片字节，不把用户文本交给 CSS 选择器。深层文档造成的 CPU 或栈问题，要先有一份不可信的 SVG/CSS 文档。当前产品路径没有这条输入。代码仍随 `react-native-svg` 打进安装包 |
| css-what | 3 moderate | `apps/mobile > react-native-svg > css-select > css-what` | 同上。没有用户可控的选择器文本 |
| minimatch | 2 moderate | `apps/mobile > expo > @expo/fingerprint > minimatch` | `@expo/fingerprint` 在开发和打包时给工程文件做指纹，不在用户记账的请求路径上。攻击面是构建机上的工程文件，不是已安装应用里的一笔记账 |

没有运行 `pnpm audit fix --force`，也没有为了消掉这 11 条而升级依赖。

## M-11 数据

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 包魔数 | FAIL | 自动化实跑已通过：`hasZipMagic` 认 `PK` 加本地文件头 `03 04` 或空档尾 `05 06`，不认扩展名。既有 `ac17-backup-sidecar.test.ts` 仍通过。真机与合入后待核实 |
| 恢复前快照 | FAIL | 自动化实跑已通过：`flowbookRestore.ts` 在替换活库前把当前库写入 `before-restore-*.db`。本切片没有改这段。真机与合入后待核实 |
| 旁路三问 | FAIL | 自动化实跑已通过：会话文件名用账本 id，显示名不进文件名。`.flowbook` 拒绝 `sessions.json` 和 `chat-sessions-*.json`。读到坏 JSON 时改名为 `.bad` 并记 `sidecar_json_unreadable`。三问都是「是」。真机与合入后待核实 |
| 保留与删除 | FAIL | 自动化实跑已通过：诊断日志保留今天和昨天，单日 512 KB 后截成最近 256 KB。审计行有 V2 触发器，禁止改和删；回退到 V1 会去掉触发器，行还在。用户在应用里一键擦除全部账本的流程，本切片没有重测。真机与合入后待核实 |
| 迁移回退 | FAIL | 自动化实跑已通过：`phase8ReleaseReadiness.test.ts` 的 `v0 -> v1 -> v2 -> v1 -> v2`。工作区名 `kept` 和一条 `audit_logs` 在回退后仍在。索引和两条触发器在 V1 时消失，再升级后索引回来。退回 0 抛出「没有 down」。真机与合入后待核实 |
| 真机恢复演练 | FAIL | 事实：待真机实操。没有人在手机上导出 `.flowbook`、改包、再恢复 |

## M-13

单一版本源是根 `package.json` 的 `1.0.0`。`packages/core/package.json`、`apps/mobile/package.json`、`apps/mobile/app.json` 的 `expo.version`、`build.gradle` 的 `versionName`、`APP_VERSION` 都是 `1.0.0`。`versionCode` 是 2。`DB_SCHEMA_VERSION` 是 2，与 `MIGRATIONS` 最高 version 相同。`CHANGELOG.md` 有行首标题 `## [1.0.0] - 2026-12-25`，原先的 `### Operations` 已改成 `### Changed`。README 有「版本回滚步骤」。

`git tag v1.0.0` 与 GitHub Release：事实：待合入后打 Tag。状态 FAIL。

## M-14 样例

没有服务端，没有 `/health`。状态 FAIL。下面三行是 2026-12-26 审查修复后的 `phase8ReleaseReadiness.test.ts` 对 `exportMergedLogs` 文本做整行包含断言、并且测试通过后留下的脱敏行。不是手机 Logcat。导出文本里还会多一条同 request id 的 `log_export_done`，这里只抄错误事件那一行。

`2026-12-25T09:00:00.000Z | ERROR | js_unhandled_error | err-phase8 | mobile.app | version=1.0.0 platform=android error_code=Error fatal=true`

`2026-12-25T09:05:00.000Z | ERROR | js_unhandled_rejection | err-reject | mobile.app | version=1.0.0 platform=android error_code=Error`

`2026-12-25T09:06:00.000Z | ERROR | js_unhandled_rejection | err-hermes | mobile.app | version=1.0.0 platform=android error_code=Error`

这三行都不含抛出的 `zz-apikey`、`zz-secret` 或 `amt-4242`。真机与合入后待核实。

## M-15 WCAG 基础项

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 名称 | FAIL | 自动化实跑已通过：首页发送、侧栏和手动记账按钮有 `accessibilityLabel`。本切片没有把这些标签去掉。真机朗读未核实 |
| 触控尺寸 | FAIL | 自动化实跑已通过：发送按钮样式仍是 44×44。加号仍用 `MIN_TOUCH_TARGET`。真机未核实 |
| 对比度 | FAIL | 没有在真机或对比度工具里量过 `theme.primary` 与 `theme.wash`。事实：未核实 |
| 键盘 | FAIL | 源码有 `returnKeyType="send"`、原生 IME inset，以及键盘弹出后的下一帧滚底。没有人在真机上看输入框是否还被键盘挡住。事实：待真机实操 |
| 语言 | FAIL | 界面文案是中文。没有逐屏核对系统朗读语言。事实：未核实 |

## 安装包

2026-12-26 审查修复后，`D:\FlowBook\apk\流记-v1.0.0-release.apk` 与 `D:\FlowBook\apk\流记-release.apk` 都是 83936576 字节。SHA-256 `060A22564266999BC0995EA4507E9044E5B3F5FF888A0899F0151F2B2F3080A3`。`assets/index.android.bundle` 是 4063984 字节。`aapt dump badging`：`versionCode='2'`，`versionName='1.0.0'`，`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'`。`git ls-files "*.apk"` 为空。真机安装未做。审查前的包是 83934436 字节，SHA-256 `D7EAF7EF36F4BBED33FAE0DCF8CC5A604EAEF0222106F391BE09BAC09A264B4C`。
