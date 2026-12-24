# Phase 6 执行计划：UI v2、10 套主题、外币校准与「流记」安装包

## 口径

Phase 5A 已按书面指令合入 main `190d1ffd53d29b2a6fe78f95cdfb48f04ce7bfbc`（PR #11，普通合并，功能分支保留）。本切片从该提交切出 `feat/phase-6-ui-v2-themes-and-fixes`。不新增 npm 依赖。不改 `packages/core` 的 `formatMinor`（仍输出 `CNY 12.34`）。不改 `tokens.ts` 里 Phase 4A 快照过的色值。不把 `bankPresetCode` 放进领域 `Account`。不把内部过渡户从 `accountChoices()` 里删掉。不提交 `local.properties`、`*.apk`、`/apk/`、`*.keystore`、`*.db`、`.env`。`stash@{0}`（`android-studio gradle.properties parallel`）不弹回本分支。

视觉合同是 `D:\flowbook-ui-stitch\v2\DESIGN_V2.md` 第 2 节。运行时没有 WebView，没有外网 CDN。结构已译成原生组件。像素对照和真机点击仍是未核实。本计划只记录本地命令证据。设置页页脚文案是「流记 v1.0 · 本机数据库第 1 版」，这是产品文案。SQLite `user_version` 仍是迁移版本 2，本文不把它说成已核实的库版本 1。

## 行为

- 流动资金校准先找同账本、同币种、未归档、`includeInNetWorth === false` 且名为「校准调整」的账户。没有就懒创建一条隐藏户，再 `reconcileBalance`。不用「日常支出」或「日常收入」做对手账户。所有失败分支记 `account_calibrate_failed`，字段只有 `reason_code` 与 `currency`。找不到账户时 `currency` 为 `UNKNOWN`。成功不记该事件。不记金额、余额或账户名。
- 资产总览列表隐藏 `isTransitionAccount(name) && !includeInNetWorth`，含按币种懒建的「校准调整」。净资产算法仍不把 `!includeInNetWorth` 算进去。分组标题是「流动资金」「估值/定期资产」「借出」「负债」。
- `currencyTotals` 只汇总 `included === true` 的原币净额。`groupKind === "liability"` 扣减，其余相加。本位币在前，其余按折合净额降序。同一外币只查一次汇率。账户行的 `baseEquivalentMinor` 来自 `snapshot.valuationBaseMinor`。没有外币计入账户时 `fxNote` 为空。汇率不可用或回退时写「参考汇率 · 离线估算」，不写具体数字。资产页「折合主币」显示净资产大数字和横向币种小卡；「分币种」逐行显示原币净额，只有外币行才写折合小字，本位币行不重复 `≈`。标题只写一次「净资产 (折合 CNY)」。
- `formatDisplayMoney` / `formatNumberOnly` / `formatSignedNumber` 在 `apps/mobile/src/ui/tokens/moneyFormat.ts`。`sign` 为 `neutral` 或未传时，负数保留减号，正数不加加号。支出仍带减号，收入仍带加号，币种后置。流水中性金额用 `theme.ink`。汇总卡只用纯数字，单位写在标题里一次。同币种流水不显示 `汇率 1.000000`。跨币种显示锁汇和折合副行，副行使用 `tabular-nums`。`packages/core` 的 `formatMinor` 仍是 `CNY 12.34`。
- 会话文件是 `files/chats/chat-sessions-${workspaceId}.json`，按账本隔离。`isForbiddenArchivePath` 拒绝 `sessions.json` 和 `chat-sessions-*.json`，两者都不进 `.flowbook`。选中会话挂在 controller 实例上，不使用进程级 Map。新建会话，以及删除当前选中会话，都会清空该账本的内存线程。冷启动或切换账本时，内存线程为空且磁盘已有历史，才载入最近一条。`degraded: true` 的失败句不写入会话文件，也不进入下一轮 `history`。支持新建、切换、置顶、删除和按标题与回合搜索。侧栏对这些操作的 `ScreenFailure` 显示错误。首条用户提问把默认标题「主对话」改成提问前 16 字。`thinkGear` 存在 `preferences.json`，默认 `low`。存盘值 `mid` 传到 `runAssistantTurn` 时映射为 `medium`。保存主题、思考档和生物识别锁都会展开已有偏好，不覆盖 `personalThemeId`、`companyIndependentTheme`、`companyThemeId`、`thinkGear`、`fontPreference`、`privacyHidden`。`companyIndependentTheme` 缺省视为开启。
- 10 套主题在 `ui/tokens/themes.ts`。个人默认 `mint_teal`，公司独立主题默认 `sea_indigo`。关闭独立主题后公司账本跟随个人主题，暖金「公司」标识仍在。选中控件用实心 `primary` 加 `onPrimary`（`#FFFFFF`，字重 700）。未选中用 `card`、`border` 和 `ink`。只读徽章仍用 `wash`。日历逾期、临期、计划色在 `calendarPaint`，不改 `tokens.ts` 的 `color` 对象。
- 「流记」侧边栏宽 82%。Android 侧滑在 `drawerOpen` 时先关侧边栏。设置齿轮是全 App 唯一设置入口。AI 首页和资产页去掉文字「设置」。Dock 用 `theme.dock`，图标是 `Sparkles` / `ReceiptText` / `Layers` / `Wallet`。输入条没有麦克风。银行标是 36px 主色圆底加简称，`customLogoSource` 只占位。`bankMarks.ts` 与 `bankIcons.tsx` 已删除。
- 冷启动「从 `.flowbook` 恢复旧账本」调用 `restoreBackupFromFile()`。`restoreBackup()` 仍留给测试桩。公司账本设置里除 4 行备份入口外，保留单独的 `.flowclaim` 行，避免丢掉公司报销包。冷启动、手动记账、资产、账务和详情页内容区内边距是 12。设置页没有右上角关闭按钮，连续保存主题时直接写回本地状态。
- 桌面名是「流记」。`app.json` 的 `slug` 仍是 `flowbook`，包名仍是 `io.github.wisdomkm.flowbook`。启动背景 `#E4EFEC`。自适应图标翻译 `logo-a-ledger-sparkle.svg`。

## 测试

`apps/mobile/tests/phase6UiV2AndFixesContract.test.ts` 覆盖众安 HKD 与 Chase USD 的懒建校准、无效金额的脱敏日志、资产页过渡户隔离与多币种合计、`formatDisplayMoney` / `formatNumberOnly` 且 `formatMinor` 仍是 `CNY 12.34`、10 套主题四阶色互异且 `onPrimary` 为 `#FFFFFF`、公司独立主题开关不覆盖生物识别/字体/隐藏金额、两个账本的会话隔离与置顶删除搜索，以及 `decideHardwareBack` 在抽屉打开时先关闭。0 skip。`architecture.test.ts` 仍是 399 行，本阶段没有往里加行。

2026-12-24 首交 `.\scripts\check.ps1` 退出码 0。41 test files，166 tests，0 skip。core 24 files / 85 tests。mobile 17 files / 81 tests。2026-12-25 审查修复后再跑退出码 0。42 test files，171 tests，0 skip。core 24/85。mobile 18/86。新增 `apps/mobile/tests/phase6ReviewFixes.test.ts`，0 skip。同日规格收口后再跑，计数不变，0 skip。密钥扫描通过。Phase 5A 是 40 files / 161 tests（mobile 16/76）。

## Android

`JAVA_HOME=D:\Andiord\jbr`。SDK `D:\DevAndroidSdk`。只跑 `.\gradlew.bat assembleRelease`，不跑 `assembleDebug`。Release 变体内嵌 `assets/index.android.bundle`。本地安装包复制到 `D:\FlowBook\apk\流记-release.apk`，并删除 `D:\FlowBook\apk\FlowBook-release.apk`。根 `.gitignore` 忽略 `*.apk` 与 `/apk/`。

| 项 | 结果 |
| --- | --- |
| `.\scripts\check.ps1` | 2026-12-25 规格收口后再跑退出码 0。42 files，171 tests，0 skip。core 24/85，mobile 18/86。审查修复时已是该计数。首交是 41 files / 166 tests（mobile 17/81） |
| `assembleRelease` | 2026-12-25 规格收口后退出码 0。`BUILD SUCCESSFUL in 52s`。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。审查修复是 44s。首交是 1m 53s |
| 本地安装包 | `D:\FlowBook\apk\流记-release.apk`，从 `apps\mobile\android\app\build\outputs\apk\release\app-release.apk` 复制。两边都是 83909904 字节。审查修复包是 83909900 字节，再早是 83906220 字节。旧的 `apk/FlowBook-release.apk` 已删除 |
| bundle / 中文名 / 图标 | zip 内有 `assets/index.android.bundle`。`resources.arsc` 含 `ic_liuqi_fg`、`ic_liuqi_bg` 和 UTF-8「流记」。`aapt dump badging`：`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'` |
| `git ls-files "*.apk"` | 空。`git check-ignore -v apk/流记-release.apk` 命中根 `.gitignore` 第 25 行 `/apk/` |

真机安装、像素对照和软键盘实机位置未核实，待用户验机。首交之后的独立审查给出 Request Changes，审查修复在 `f14b47f578c85fcacc77d57ef51f6d0dced48f0a`。2026-12-25 规格收口：`neutral` 与未传符号的负数保留减号；分币种不重复本位币折合行；中性流水用 `theme.ink`；设置主题块去掉未使用的 `MIN_TOUCH_TARGET`。本次二次复核后，用户书面批准在本地 check、Release APK 与远端 `check` 变绿后，将 PR #12 普通合并进 main，不删除功能分支。
