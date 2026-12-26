# Phase 13 执行计划：发送后贴底与本季期间栏

## 口径

Phase 12 已合入 main `360ec08a2a3831fc3b2e88dedb0b1a7763607e44`。本切片从这次 main 切出 `feat/phase-13-send-scroll-and-quarter-bar`。只改账务页「本季」期间胶囊，以及首页发送后把新气泡贴到输入框上方。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `architecture.test.ts` 加行。新测试在 `apps/mobile/tests/phase13SendScrollAndQuarterContract.test.ts`。收口后 `AiHomeScreen.tsx` 356 行，`FinanceHubPersonalScreen.tsx` 221 行。最长仍是 `AiHomeScreen.tsx` 的 356 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。版本保持 1.0.0，`versionCode` 保持 2，`DB_SCHEMA_VERSION` 保持 2。收口按书面指令在必选检查变绿后普通合并 PR #22，不删除功能分支。不打 tag，不发 GitHub Release。

真机目测与 M-11 恢复演练都没有做。事实：待真机实操。状态 FAIL。`pnpm audit` 沿用 2026-12-26 在 `5751457b967d660ac69fd17b4e3bc9a8e0b2bdfc` 的结果：退出码 1，11 个漏洞（9 moderate，2 high）。本切片没有重跑 audit。

Phase 13 契约是和修复一起写的，然后一次通过。没有先把旧树跑红。M-06 按「回归测试在修之前失败」记 FAIL。

## 根因

对照留期 `AssistantScreen.kt`：它同时看 `imeBottom` 和 `viewportHeight`，视口一变且用户没有在拖，就贴到底。FlowBook 首页在点发送后，新的「流记助手 + 思考中…」气泡会有约 0.7–1.9 秒被输入框切掉下半截。真机日志是 `req_1798274158673_63` 与 `req_1798274235429_85`。三处叠在一起：

1. `onLayout` 只在 `keyboardOpenRef.current` 为真时贴底。`keyboardDidHide` 只把这个标志写成 false，不滚。发送会 `Keyboard.dismiss()`，软键盘收起改变视口高度时没有重贴。
2. `onContentSizeChange` 丢掉 `(width, height)`，立刻 `scrollToEnd({ animated: false })`。React Native Android Fabric 在新气泡第一帧容易用上 `ReactScrollView` 里过期的内容高度，少滚大约一个气泡。
3. `send()` 只在第 0 毫秒跑了两层 `requestAnimationFrame`，盖不住 Android 软键盘收回（约 200ms）之后的布局提交。首字到达前，新气泡一直被输入框挡住。

没有新增日志事件。思维链和回复正文仍不进日志。

## 行为

- 账务页 `current.mode === "quarter"` 时，期间胶囊是同款 `periodCapsule` 的 `View`，标题来自共用的 `periodLabel`。左右箭头仍调用 `shiftPersonalPeriod`，切换上一季和下一季。`month`、`year`、`custom_range` 仍是 `Pressable`，`onPress={() => setPicking(true)}`，并保留 `ChevronDown`。四种模式共用同一高度和圆角。
- `stick()` 记下 `contentHeightRef` 与 `layoutHeightRef`。两边都大于 0 时只 `scrollTo({ y: Math.max(0, contentHeight - layoutHeight), animated: false })`。高度还没量出来时才走 `scrollToEnd({ animated: false })`。两条路径互斥，后一次调用不会盖掉已经量出的偏移。
- `stickIfFollowing()` 在组件仍挂载、用户没有离开底部、也没有在拖时才贴底。`onContentSizeChange` 写入内容高度后立刻贴底，并在下一帧再贴一次。`onLayout` 写入视口高度后贴底。不再用 `keyboardOpenRef` 挡住 `onLayout`。`keyboardDidShow` 仍可使用这个标志。
- `keyboardDidHide` 把标志写成 false，并在下一帧调用 `stickIfFollowing()`。
- 延迟常量是 `IME_SETTLE_DELAYS_MS`，值为 80 与 240。`scheduleTailSettle()` 先 `clearSettleTimers()`，再排一帧和这两次延迟。用户中途上滑后不再被拉回去。卸载时 `mountedRef` 写成 false，并清掉全部定时器，避免卸载后还滚动。
- 切换账本或第一条消息变化时，`awayFromTail` 归零，`contentHeightRef` 归零，并清掉尚未触发的贴底定时器。
- `send()` 保留把 `awayFromTail` 与 `userDraggingRef` 清掉，以及双 `requestAnimationFrame` 调用 `stickRef`。紧接着调用 `scheduleTailSettle()`。发送完成的 `.then` 仍在两个标志都为 false 时调用 `stick()`。`followExpand` 的 60ms 定时器保留。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 收口退出码 0。Already up to date，506ms。锁文件没有新包。初版是 548ms |
| `.\scripts\check.ps1` | 2026-12-26 收口第一次退出码 1：契约从 `contentHeightRef.current = 0` 起截，漏掉上一行 `awayFromTail`。只改了这个切片后再跑，退出码 0。typecheck 通过。54 test files，218 tests，0 skip。core 29 files / 104 tests。mobile 25 files / 114 tests。密钥扫描通过。版本发布检查通过：1.0.0 与 CHANGELOG、Dependabot 一致。安装包数字是这次通过之后写入的，没有再跑第三次检查。SQLite ExperimentalWarning 不是失败。初版文档写入前也是 54 files / 218 tests |
| `assembleRelease` | 2026-12-26 收口退出码 0。`BUILD SUCCESSFUL in 45s`。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 10011ms，3181 modules。初版是 47s，Bundled 10829ms |
| 本地安装包 | 收口后 `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83979185 字节。SHA-256 `5CD461604A632002F0158D1D02E60C8063E85BC31F41846DFCA77CFC710EE710`。初版是 83978817 字节，SHA-256 `27E7763E147A9ACDB91C4FD1835946DCC35FAE8DD03B3AB2554A5B8B7BD8E068` |
| bundle / badging | 收口后 zip 含 `assets/index.android.bundle`，长度 4105428。初版是 4105060。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |
| 真机目测 | 事实：待真机实操。状态 FAIL |
| M-11 恢复演练 | 事实：待真机实操。状态 FAIL |

Phase 12 审查修复包是 83977809 字节，SHA-256 `5E3B99D4700B6683CDDDC31F7FD3F3B3797A26AE21B07162ED297FD179D4DE00`。本切片换了本地安装包，没有把那次记录标成发布完成。
