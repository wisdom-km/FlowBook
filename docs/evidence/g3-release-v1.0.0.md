# G3 发布门证据：流记 v1.0.0

档位：长期。`[D]` 是。`[P]` 是。

产品基线是 `54f697a91d78b15b62e74e45cda1132af4f08463`（PR #22 合入 main）。本文件只改文档，不改业务源码、测试、锁文件或安装包。2026-12-26 写入时，包含本文件的提交号、该提交的 GitHub Actions、`v1.0.0` 标签和 GitHub Release 都还没有。这三样不预写编号，也不标 PASS。

环境：Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。命令都在 `D:\FlowBook`。Android 构建用 `JAVA_HOME=D:\Andiord\jbr` 与 SDK `D:\DevAndroidSdk`。

## 用户 2026-12-26 书面确认

1. 真机目测已通过：发送后 AI 气泡完整展示不遮挡、短思考区无空白、支付宝风滚轮日期选择器与本季纯展示栏正常、苹果风设置页正常。安装包是 `流记-v1.0.0-release.apk`，SHA-256 `5CD461604A632002F0158D1D02E60C8063E85BC31F41846DFCA77CFC710EE710`。本会话没有旁观手机，证据是用户书面原话。
2. M-11 真机备份/恢复演练已通过：已在真机导出 `.flowbook` 备份、新增测试账后从备份恢复，测试账已回滚且原账目完好。没有把备份文件附进仓库。
3. M-10 第 5 条已确认：用户已在 API 服务商后台设置消费/额度上限，且客户端本地 20/min、200/day 频次保护生效。本会话没有打开服务商后台。
4. M-09 书面豁免原话见 `docs/WAIVERS.md` W-001，关联 `docs/adr/0006-waive-prod-audit-for-v1.0.0.md`。

## G3 门禁表

| 编号 | 级别 | 状态 | 证据 |
| --- | --- | --- | --- |
| M-02 | MUST | FAIL | 产品基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 上，main 推送触发的必选检查 `check` 已成功：https://github.com/wisdom-km/FlowBook/actions/runs/51933431015 ，job https://github.com/wisdom-km/FlowBook/actions/runs/51933431015/job/160567439804 。该次检查覆盖的是合入 PR #22 的业务源码。包含本证据文件的提交还没有自己的 `check` 运行，不能把基线运行写成这一提交的 PASS。本地 `.\scripts\check.ps1` 在写入本文件之后才跑，退出码不预写 |
| M-09 | MUST | WAIVED | W-001，`docs/WAIVERS.md`，2026-12-26。复查条件：下一次升级 Expo SDK 时重跑 `pnpm audit --prod`。见下方审计实跑 |
| M-10 | MUST | PASS | 8 条见下方。第 5 条是用户 2026-12-26 书面确认。其余 7 条的业务代码相对基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 未改，沿用该提交已进库的测试。ASVS L1 全文仍是未核实，不把抽查写成 L1 通过 |
| M-11 | MUST | PASS | 真机演练见用户书面确认第 2 条。迁移回退测试在基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 的 `apps/mobile/tests/phase8ReleaseReadiness.test.ts`，该提交的 `check` 已成功。本封板没有改备份代码 |
| M-13 | MUST | FAIL | 根 `package.json` 与 CHANGELOG、README 回滚步骤已写。`CHANGELOG.md` 行首是 `## [1.0.0] - 2026-12-26`。`git tag v1.0.0` 与 GitHub Release 在本文件落盘时还没有。事实：待本文件合入 main 且该推送的 `check` 成功后再打标签 |
| M-14 | MUST | FAIL | 没有自有服务端，没有 `/health`，健康检查不适用。脱敏样例来自基线上的单测，不是这次新的真机日志文件。没有新的手机 Logcat 附件，不把单测样例写成发布 PASS。样例见下方 |
| M-15 | SHOULD | FAIL | 对比度、大字号和真机朗读没有测。用户书面确认的是气泡、短思考区、日期滚轮、本季展示栏和设置页，不是 WCAG 测量。事实：未核实 |

结论：用户已于 2026-12-26 书面批准发布。落盘时 MUST 仍有 FAIL：M-02（本提交的 `check` 尚未发生）、M-13（标签与 Release 尚未发生）、M-14（没有新的真机日志附件）。M-09 为 WAIVED（W-001）。M-15 为 FAIL，级别是 SHOULD。不把尚未发生的标签写成 PASS。

## M-10 八条

| # | 状态 | 证据 |
| --- | --- | --- |
| 1 校验不只在界面 | PASS | 基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 的业务源码未改。金额、账本和助手规则仍在 `packages/core`。界面收到 `Result` 和人话。理由：本封板只改文档 |
| 2 默认拒绝 | PASS | 同上。`authorizeWorkspace` 仍拒绝会计读个人账本。本封板没有放宽它 |
| 3 参数化 SQL | PASS | 同上。迁移回退测试用 `?` 占位写入工作区和审计行。`SCHEMA_V2_DOWN` 只有固定的 DROP |
| 4 密钥不进仓库 | PASS | 同上。Release 口令只读环境变量。未设置 `FLOWBOOK_RELEASE_STORE_FILE` 时仍用调试签名。本封板不提交 `*.apk` 或 keystore。写入本文件之后的密钥扫描结果不预写 |
| 5 限流和费用上限 | PASS | 用户 2026-12-26 书面确认：已在 API 服务商后台设置消费/额度上限，且客户端本地 20/min、200/day 频次保护生效。代码侧 `createAiRateLimiter` 默认仍是每分钟 20 次、本地自然日 200 次，本封板没有改这段代码。本会话没有登录服务商后台 |
| 6 模型输出不可信 | PASS | 基线业务源码未改。本封板没有新增 `eval`、SQL 拼接或按模型正文写文件 |
| 7 登录和加密用成熟方案 | PASS | 基线业务源码未改。生物识别仍是 `expo-local-authentication`，密钥仍是 `expo-secure-store`。没有新的自写加密 |
| 8 错误不泄露内部信息 | PASS | 基线业务源码未改。`rate_limited` 的人话仍指向稍后再试，并建议在服务商后台设置费用上限。全局捕获只记 `error_code`。真机 Logcat 本次没有新附件，这一条的依据是基线代码与单测，不是新的手机日志 |

### OWASP ASVS L1 自查

没有逐条对照 ASVS 的全部 L1 要求。完整 L1 记为未核实。下表不把抽查标成 PASS。

| 主题 | 状态 | 证据 |
| --- | --- | --- |
| 访问控制 | FAIL | 基线里会计读个人账本的拒绝仍在核心。完整 L1 未逐条对照。事实：未核实 |
| 输入与注入 | FAIL | 基线 SQL 使用占位符或固定 DROP。完整 L1 未逐条对照。事实：未核实 |
| 加密与密钥 | FAIL | 基线没有新的自写密码学。完整 L1 未逐条对照。事实：未核实 |
| 错误与日志 | FAIL | 单测确认异常消息和 `zz-apikey` 不在导出的落盘行里。真机 Logcat 未附。事实：未核实 |
| 通信 | FAIL | 模型请求仍由用户自备的 HTTPS 接入点发出。没有审查证书绑定。事实：未核实 |
| 配置与依赖 | FAIL | `pnpm audit --prod` 退出码 1，11 条见 W-001。Dependabot 已配置。PR #15、#16、#17 本次不动 |

## M-09 审计

2026-12-26，工作目录 `D:\FlowBook`，HEAD `54f697a91d78b15b62e74e45cda1132af4f08463`，执行 `pnpm audit --prod`，退出码 1。输出末行：`11 vulnerabilities found`，`Severity: 9 moderate | 2 high`。没有运行 `pnpm audit fix --force`。

| 级别 | 包 | 路径 | 公告 |
| --- | --- | --- | --- |
| high | domutils | `apps__mobile>react-native-svg>css-select>domutils` | GHSA-42h4-gpjh-8xhf，GHSA-67qx-9g9r-35qr |
| moderate | domutils | 同上 | GHSA-qx47-vpjg-465w，GHSA-f3vc-4w2g-4762，GHSA-5pwf-qwq7-cwxj，GHSA-pvqx-4ghw-x6gp |
| moderate | css-what | `apps__mobile>react-native-svg>css-select>css-what` | GHSA-4x64-245j-54h4，GHSA-2xp8-p559-r942，GHSA-9j36-46c5-8qff |
| moderate | minimatch | `apps__mobile>expo>@expo/fingerprint>minimatch` | GHSA-g3hv-75wg-m249，GHSA-c859-jr93-m5j4 |

合计 2 high + 9 moderate = 11。对 `*.ts`、`*.tsx`、`*.js`、`*.mjs` 搜索 `SvgXml`、`css-select`、`domutils`、`css-what`、`@expo/fingerprint`、`minimatch`，没有匹配。这只说明产品源码没有直接调用这些名字。状态是 WAIVED（W-001），不是「0 漏洞」。

## M-11 数据

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 包魔数 | PASS | 基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 未改备份代码。`hasZipMagic` 认 `PK` 加本地文件头 `03 04` 或空档尾 `05 06`。该提交的 `check` 已包含 `ac17-backup-sidecar.test.ts` |
| 恢复前快照 | PASS | 同上。`flowbookRestore.ts` 在替换活库前把当前库写入 `before-restore-*.db`。本封板没有改这段 |
| 旁路三问 | PASS | 同上。会话文件名用账本 id。`.flowbook` 拒绝 `sessions.json` 和 `chat-sessions-*.json`。读到坏 JSON 时改名为 `.bad` |
| 保留与删除 | PASS | 同上。诊断日志保留今天和昨天。审计行有 V2 触发器。本封板没有改这段 |
| 迁移回退 | PASS | 同上。`phase8ReleaseReadiness.test.ts` 的 `v0 -> v1 -> v2 -> v1 -> v2` 已在基线 `check` 里通过。退回 0 会抛出「没有 down」 |
| 真机恢复演练 | PASS | 用户 2026-12-26 书面确认：已在真机导出 `.flowbook` 备份，新增测试账后从备份恢复，测试账已回滚且原账目完好。备份文件没有进 Git |

## M-13

单一版本源是根 `package.json` 的 `1.0.0`。`packages/core/package.json`、`apps/mobile/package.json`、`apps/mobile/app.json` 的 `expo.version`、`build.gradle` 的 `versionName`、`APP_VERSION` 都是 `1.0.0`。`versionCode` 是 2。`DB_SCHEMA_VERSION` 是 2。`CHANGELOG.md` 行首标题是 `## [1.0.0] - 2026-12-26`。README 有「版本回滚步骤」，并写明覆盖升级与回滚前先导出 `.flowbook`。

`git tag v1.0.0` 与 GitHub Release：本文件落盘时还没有。状态 FAIL。

## M-14 样例

没有服务端，没有 `/health`。状态 FAIL。下面三行是基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 上 `phase8ReleaseReadiness.test.ts` 对 `exportMergedLogs` 的整行断言。不是这次新抓的手机 Logcat。

`2026-12-25T09:00:00.000Z | ERROR | js_unhandled_error | err-phase8 | mobile.app | version=1.0.0 platform=android error_code=Error fatal=true`

`2026-12-25T09:05:00.000Z | ERROR | js_unhandled_rejection | err-reject | mobile.app | version=1.0.0 platform=android error_code=Error`

`2026-12-25T09:06:00.000Z | ERROR | js_unhandled_rejection | err-hermes | mobile.app | version=1.0.0 platform=android error_code=Error`

这三行都不含 `zz-apikey`、`zz-secret` 或 `amt-4242`。真机日志文件本次没有附上。

## M-15 WCAG 基础项

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 名称 | FAIL | 基线里首页发送、侧栏和手动记账按钮有 `accessibilityLabel`。真机朗读未测。事实：未核实 |
| 触控尺寸 | FAIL | 基线里发送按钮样式仍是 44×44。真机未按 WCAG 测量。事实：未核实 |
| 对比度 | FAIL | 没有量过 `theme.primary` 与 `theme.wash`。事实：未核实 |
| 键盘 | FAIL | 用户书面确认发送后 AI 气泡完整展示、不被遮挡。没有按 WCAG 键盘项做测量。事实：未核实 |
| 语言 | FAIL | 界面文案是中文。没有逐屏核对系统朗读语言。事实：未核实 |

## 安装包

2026-12-26 在写入本文件之前，`D:\FlowBook\apk\流记-v1.0.0-release.apk` 为 83979185 字节。SHA-256 `5CD461604A632002F0158D1D02E60C8063E85BC31F41846DFCA77CFC710EE710`。这与 Phase 13 收口、并已合入基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 的那份安装包是同一哈希。该次 `aapt dump badging`（同一哈希，记在该提交的 `AGENTS.md`）：`versionCode='2'`，`versionName='1.0.0'`，`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'`。同一记录里的 `assets/index.android.bundle` 是 4105428 字节。未设置 `FLOWBOOK_RELEASE_STORE_FILE`，签名用的是调试密钥库。`git ls-files "*.apk"` 为空。安装包不进 Git。

更早的包不再作为这一版的校验值：Phase 13 初版是 83978817 字节，SHA-256 `27E7763E147A9ACDB91C4FD1835946DCC35FAE8DD03B3AB2554A5B8B7BD8E068`。Phase 8 审查修复后的包是 83936576 字节，SHA-256 `060A22564266999BC0995EA4507E9044E5B3F5FF888A0899F0151F2B2F3080A3`。
