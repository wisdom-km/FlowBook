# Phase 13 执行计划：发送后贴底与本季期间栏

## 口径

Phase 12 已合入 main `360ec08a2a3831fc3b2e88dedb0b1a7763607e44`。本切片从这次 main 切出 `feat/phase-13-send-scroll-and-quarter-bar`。只改账务页「本季」期间胶囊，以及首页发送后把新气泡贴到输入框上方。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `architecture.test.ts` 加行。新测试在 `apps/mobile/tests/phase13SendScrollAndQuarterContract.test.ts`。本次改动的 `.ts` / `.tsx` 里，`AiHomeScreen.tsx` 341 行，`FinanceHubPersonalScreen.tsx` 220 行，新契约 46 行。最长是 `AiHomeScreen.tsx` 的 341 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。版本保持 1.0.0，`versionCode` 保持 2，`DB_SCHEMA_VERSION` 保持 2。新 PR 保持 OPEN。不打 tag，不发 GitHub Release。

真机目测与 M-11 恢复演练都没有做。事实：待真机实操。状态 FAIL。`pnpm audit` 沿用 2026-12-26 在 `5751457b967d660ac69fd17b4e3bc9a8e0b2bdfc` 的结果：退出码 1，11 个漏洞（9 moderate，2 high）。本切片没有重跑 audit。

Phase 13 契约是和修复一起写的，然后一次通过。没有先把旧树跑红。M-06 按「回归测试在修之前失败」记 FAIL。

## 根因

对照留期 `AssistantScreen.kt`：它同时看 `imeBottom` 和 `viewportHeight`，视口一变且用户没有在拖，就贴到底。FlowBook 首页在点发送后，新的「流记助手 + 思考中…」气泡会有约 0.7–1.9 秒被输入框切掉下半截。真机日志是 `req_1798274158673_63` 与 `req_1798274235429_85`。三处叠在一起：

1. `onLayout` 只在 `keyboardOpenRef.current` 为真时贴底。`keyboardDidHide` 只把这个标志写成 false，不滚。发送会 `Keyboard.dismiss()`，软键盘收起改变视口高度时没有重贴。
2. `onContentSizeChange` 丢掉 `(width, height)`，立刻 `scrollToEnd({ animated: false })`。React Native Android Fabric 在新气泡第一帧容易用上 `ReactScrollView` 里过期的内容高度，少滚大约一个气泡。
3. `send()` 只在第 0 毫秒跑了两层 `requestAnimationFrame`，盖不住 Android 软键盘收回（约 200ms）之后的布局提交。首字到达前，新气泡一直被输入框挡住。

没有新增日志事件。思维链和回复正文仍不进日志。

## 行为

- 账务页 `current.mode === "quarter"` 时，期间胶囊是同款 `periodCapsule` 的 `View`，只显示 `model.periodTitle`。左右 `‹` `›` 仍调用 `shiftPersonalPeriod`，切换上一季和下一季。`month`、`year`、`custom_range` 仍是 `Pressable`，`onPress={() => setPicking(true)}`，并保留 `ChevronDown`。四种模式共用同一高度和圆角。
- `stick()` 记下 `contentHeightRef` 与 `layoutHeightRef`。两边都大于 0 时，先 `scrollTo({ y: Math.max(0, contentHeight - layoutHeight), animated: false })`，再 `scrollToEnd({ animated: false })`。
- `onContentSizeChange` 写入内容高度。用户没有离开底部、也没有在拖时，立刻贴底，并在下一帧再贴一次。
- `onLayout` 写入视口高度。同样的守卫下贴底。不再用 `keyboardOpenRef` 挡住这次贴底。`keyboardDidShow` 仍可使用这个标志。
- `keyboardDidHide` 把标志写成 false，并在下一帧、同样的守卫下贴底。
- `send()` 保留把 `awayFromTail` 与 `userDraggingRef` 清掉，以及双 `requestAnimationFrame` 调用 `stickRef`。紧接着调用 `scheduleTailSettle()`：清掉旧定时器，排一帧贴底，再在 80ms 和 240ms 各贴一次。用户中途上滑后，这三次都不再把列表拉回去。
- 发送完成的 `.then` 仍在两个标志都为 false 时调用 `stick()`。`followExpand` 的 60ms 定时器保留。卸载时清掉 `followTimer` 和 `settleTimersRef` 里的全部定时器。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 退出码 0。Already up to date，548ms。锁文件没有新包 |
| `.\scripts\check.ps1` | 2026-12-26 文档写入前退出码 0。typecheck 通过。54 test files，218 tests，0 skip。core 29 files / 104 tests。mobile 25 files / 114 tests。密钥扫描通过。版本发布检查通过：1.0.0 与 CHANGELOG、Dependabot 一致。写入本段后再次执行，退出码 0，测试数不变（54 test files，218 tests，0 skip；core 29/104，mobile 25/114）。SQLite ExperimentalWarning 不是失败 |
| `assembleRelease` | 2026-12-26 退出码 0。`BUILD SUCCESSFUL in 47s`。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 10829ms，3181 modules |
| 本地安装包 | `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83978817 字节。SHA-256 `27E7763E147A9ACDB91C4FD1835946DCC35FAE8DD03B3AB2554A5B8B7BD8E068` |
| bundle / badging | zip 含 `assets/index.android.bundle`，长度 4105060。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |
| 真机目测 | 事实：待真机实操。状态 FAIL |
| M-11 恢复演练 | 事实：待真机实操。状态 FAIL |

Phase 12 审查修复包是 83977809 字节，SHA-256 `5E3B99D4700B6683CDDDC31F7FD3F3B3797A26AE21B07162ED297FD179D4DE00`。本切片换了本地安装包，没有把那次记录标成发布完成。
