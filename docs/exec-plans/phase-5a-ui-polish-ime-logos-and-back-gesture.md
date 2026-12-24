# Phase 5A 执行计划：真机质感、键盘避让、银行矢量标与侧滑返回

## 口径

Phase 4C 已合入 main `39aeea2f1e3fd2023bd1ac3bcbaa4571e75c4f52`。本切片从该提交切出 `feat/phase-5a-ui-polish-ime-logos-and-back-gesture`。不新增 npm 依赖。不改领域 `Account`。不把内部过渡户从 `accountChoices()` 里删掉，过账仍使用「日常支出」「日常收入」。不提交 `local.properties`、`*.apk`、`/apk/`、`*.keystore`、`*.db`、`.env`。Android Studio 改过的 `gradle.properties` 留在 `stash@{0}`（`android-studio gradle.properties parallel`），不弹回本分支。

真机点击、像素对照和装机后的软键盘位置仍是未核实。本计划只记录本地命令证据。

## 行为

- 状态栏图标用 React Native `<StatusBar barStyle="dark-content" />`。RN 0.88 的 `StatusBar` 类型和原生模块已经去掉 `backgroundColor` 与 `translucent`，只剩 `setStyle` / `setHidden`。`styles.xml` 里状态栏本来就是透明，并补了 `android:windowLightStatusBar`。二级页和叠加层用 `SafeAreaView edges={["top","left","right"]}`，滚动内容不再盖住状态栏文字。
- `KeyboardSafeView`：iOS 用 `KeyboardAvoidingView behavior="padding"`；Android 用 `keyboardDidShow` / `keyboardDidHide` 的 `endCoordinates.height` 做 `paddingBottom`，收起时归零，不另加底栏安全区。首页、手动记账、设置、银行选择、冷启动、账单详情、账户详情、确认入账、账单导入、批量确认和借贷页都接了它。抽屉在键盘打开时用同一高度抬起，并在打开时把内容底边距收成 16，避免和底栏安全区叠两层。
- 34 个 `BANK_PRESETS` 都有 `tokens/bankPalette.ts` 里的品牌色和 `ui/icons/bankMarks.ts` 里的矢量路径。`BankBadge` 画 32×32 圆形标，不再用两字母缩写。色值只在 `tokens/`。
- 手动记一笔只把 `includeInNetWorth === true` 且不是「校准调整」「日常支出」「日常收入」的账户放进收付账户。支出/收入芯片在后台映射到过渡户。过渡户缺失时只提示，不入账。
- 抽屉卡片和 `FlowButtons` 用 `radius.button`（14）。分组卡仍是 16，抽屉顶仍是 24，快捷模板仍是胶囊。
- 设置页输入框用浅灰底、1px 边框、12px 圆角。隐藏金额、字体和生物识别切换即保存。对话模型和识图模型各有「测试连通」。探活是 `POST /chat/completions`，`max_tokens: 8`，`stream: false`，10 秒超时。成功文案是「连通成功 · xxx ms」，失败带 HTTP 状态、超时或网络错误，并带 `request_id`。日志复用 `ai_request_done` / `ai_request_failed`，不记密钥和正文。
- 冷启动只剩 2 步。第 3 步 AI 配置已去掉。币种和银行不再加「已选」前缀。公司账本仍是单独表单。
- 二级页去掉顶部「返回」「关闭」文字。底部抽屉仍可点遮罩关闭，确认动作里的「取消」保留。侧滑优先级在 `backNavigation.ts`：确认卡、切换抽屉、日历抽屉、overlay、二级页、非首页 Tab，然后首页第一次提示「再滑一次退出 FlowBook」，2000ms 内第二次调用 `BackHandler.exitApp()`。
- 默认汇率地址改为 `https://open.er-api.com/v6/latest/${base}`。小数按字符串转 `rate_e6`，例如 `7.2345` 得到 `7234500`。旧的整数 `rate_e6` 响应和自定义 `buildUrl` 仍可用。断网、超时和非 2xx 仍回退内置表，只记一次 `fx_rate_fallback`，原因仍是 `offline`、`http_status` 或 `invalid_body`。
- 生物识别只在上一次是 `background`、下一次是 `active` 时重新上锁。分享或选文件常见的 `inactive` 回到 `active` 不再误锁。首次进入只刷新状态。

## 测试

`apps/mobile/tests/phase5aUiPolishContract.test.ts` 覆盖侧滑状态机、探活成功/401/超时、日志不含哨兵密钥、空输入沿用已存密钥、收付账户过滤、公开汇率解析与缓存、超时只告警一次、34 个预设的色与路径、以及前台重锁条件。`architecture.test.ts` 仍在 `pnpm test` 里。0 skip。

2026-12-24 本地 `.\scripts\check.ps1` 退出码 0。40 test files，161 tests，0 skip。core 24 files / 85 tests。mobile 16 files / 76 tests。Phase 4C 审查修复后是 39 files / 153 tests（mobile 15/68）。

## Android

`JAVA_HOME=D:\Andiord\jbr`。SDK `D:\DevAndroidSdk`。只跑 `.\gradlew.bat assembleRelease`，不跑 `assembleDebug`。Release 变体内嵌 `assets/index.android.bundle`。本地安装包复制到 `D:\FlowBook\apk\FlowBook-release.apk`。根 `.gitignore` 忽略 `*.apk` 与 `/apk/`。

| 项 | 结果 |
| --- | --- |
| `.\scripts\check.ps1` | 退出码 0。40 files，161 tests，0 skip |
| `assembleRelease` | 退出码 0。`BUILD SUCCESSFUL in 50s`。`JAVA_HOME=D:\Andiord\jbr` |
| 本地安装包 | `D:\FlowBook\apk\FlowBook-release.apk`，从 `apps\mobile\android\app\build\outputs\apk\release\app-release.apk` 复制。两边都是 83861828 字节 |
| 体积 | 83861828 字节，79.977 MiB（83861828 / 1048576） |
| bundle | `jar tf` 命中 `assets/index.android.bundle` |
| `git ls-files "*.apk"` | 空。`git check-ignore -v apk/FlowBook-release.apk` 命中根 `.gitignore` 第 25 行 `/apk/` |

真机安装、像素对照和软键盘实机位置未核实。
