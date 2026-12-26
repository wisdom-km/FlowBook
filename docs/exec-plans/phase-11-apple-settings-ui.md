# Phase 11 执行计划：设置页改成分组列表

## 口径

Phase 10 已合入 main `fc04188e56c527928b9dddb76210fa2851998df2`。本切片从这次 main 切出 `feat/phase-11-apple-settings-ui`。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `architecture.test.ts` 加行。新测试在 `apps/mobile/tests/phase11AppleSettingsContract.test.ts`。改动的 `.ts` / `.tsx` 最长是 `apps/mobile/src/ui/screens/SettingsDiagnosticsScreen.tsx`，195 行。三个设置文件都不超过 260 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。版本保持 1.0.0，`versionCode` 保持 2，`DB_SCHEMA_VERSION` 保持 2。新 PR 保持 OPEN。不打 tag，不发 GitHub Release。

这是 Android 界面，借用 iOS 设置页的分组标题、圆角卡片、内缩分割线和页脚小字。不声称符合 Apple HIG。

真机目测与 M-11 恢复演练都没有做。事实：待真机实操。状态 FAIL。

## 行为

- 设置页底色仍是 `theme.canvas`。左右内边距 16，底部 32。顶部改用 48dp 的 `ScreenTopBar`，标题「设置」，没有返回按钮。成功提示是圆角 12 的浅色条，字用 `theme.primary`。
- 分组标题 13px、`inkMuted`，左内缩 16，和卡片里 28×28 徽章的左缘对齐。说明文字改到卡片下方，12px、行高 17。
- 15 个徽章色和白色图标色只写在 `apps/mobile/src/ui/tokens/settingsPalette.ts`。卡片圆角 20，分割线从左侧 56 起，不切断图标。行高至少 52，可点热区至少 44。
- 外观、模型、备份和诊断日志都改成这种行。诊断日志不再用整宽主按钮。备份、恢复、导入、公司账本、报销包和分享日志的原有调用不变。公司账本才显示报销包那一行。
- 主题、字体、隐藏金额、生物识别、双模型和思考强度的保存路径不变。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 退出码 0。Already up to date，563ms。锁文件没有新包 |
| `.\scripts\check.ps1` | 2026-12-26 文档写入前退出码 0。typecheck 通过。51 test files，212 tests，0 skip。core 28 files / 102 tests。mobile 23 files / 110 tests。密钥扫描通过。`node scripts/check-release.mjs` 通过：1.0.0 与 CHANGELOG、Dependabot 一致。写入本文后再次执行，退出码 0，测试数不变。SQLite ExperimentalWarning 不是失败 |
| `assembleRelease` | 2026-12-26 退出码 0。`BUILD SUCCESSFUL in 47s`。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 9747ms，3180 modules |
| 本地安装包 | `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83970905 字节。SHA-256 `A781A3D66438393986A1BF393EC8DD0BA257C61F87C30F818548B5E067F9C2F3` |
| bundle / badging | zip 含 `assets/index.android.bundle`，长度 4097148。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |
| 真机目测 | 事实：待真机实操。状态 FAIL |
| M-11 恢复演练 | 事实：待真机实操。状态 FAIL |

Phase 10 审查收口包是 83969437 字节，SHA-256 `78737AF2F4413A0EE0C95CB5E36DD974FD4B8DAEF00C433CC26AB8BCB2B09881`。本切片换了本地安装包，没有把那次记录标成发布完成。
