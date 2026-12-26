# Phase 12 执行计划：思考区空白与期间选择器

## 口径

Phase 11 已合入 main `7c4dc1670c2fd4d9e206b7d255c630ea4365f445`。本切片从这次 main 切出 `feat/phase-12-ai-bubble-and-alipay-date-picker`。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `architecture.test.ts` 加行。新测试在 `packages/core/tests/phase12QuickRange.test.ts` 与 `apps/mobile/tests/phase12AiBubbleAndDatePickerContract.test.ts`。改动的 `.ts` / `.tsx` 最长仍是 `apps/mobile/tests/phase10UxAndSpeedContract.test.ts`，360 行。审查修复后 `DateWheelColumn.tsx` 108 行，`CustomRangeSheet.tsx` 257 行，`personalPeriod.ts` 346 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。版本保持 1.0.0，`versionCode` 保持 2，`DB_SCHEMA_VERSION` 保持 2。新 PR 保持 OPEN。不打 tag，不发 GitHub Release。

真机目测与 M-11 恢复演练都没有做。事实：待真机实操。状态 FAIL。

审查修复仍在同一分支，不新开 PR。滚轮在内容高度出来后再无动画对齐，点选和半行停住都不会被随后的瞬时滚动打断。本季和本年打开抽屉时走 `periodDateRange`，不再把整季或整年收成单月。流式思考只改高度，不调用会清掉上滑守卫的 `onLayoutExpand`；收起时把高度缓存清零。抽屉按钮高度用 `BUTTON_MIN_HEIGHT`，粗体用 `typeRole.emphasis`。快捷区间只算一次。

## 根因

真机日志 `req_1798267498941_22`（`reasoning_chars=21`，只有 1 行）和 `req_1798267472513_16`（`reasoning_chars=111`）对上同一现象：短思维链下方出现大片空白，正文被顶到输入框下面。原 `AiBubble.tsx` 用 `<ScrollView style={{ maxHeight: 160 }}>` 画思考区。React Native Android Fabric（Yoga）里 ScrollView 默认带 `flexGrow: 1`，短文本也会被拉到 160dp。修法是短思考只用普通 `View` + `Text`；超过 180 字或 6 行才用 ScrollView，并写上 `flexGrow: 0` 与 `maxHeight: 150`。没有新增日志事件，思维链正文仍不进日志。

## 行为

- 思考区展开时放进浅底圆角盒。收起时胶囊和正文之间只留 8dp，不再画分割线。展开且下面有正文时，分割线用 `StyleSheet.hairlineWidth`。
- 正文标题 14.5 / 700 / `theme.primary`，正文 15 / 行高 21，列表和提示条间距收紧。Phase 9 契约里锁定的 `height: 8` 与 `fontSize: 15.5` 改成这两个新数字。
- 展开、收起，以及思考盒 `onLayout` 高度变化，都会通知末条消息的 `onLayoutExpand`。首页在两帧之后再补一次 60ms 的滚底，卸载时清掉计时器。只有用户没有拖离底部才滚。
- `quickRangeSelection` 从今天往前推 1、3、6、12 个自然月。月末按目标月天数钳位。非法日期回退到 `2026-01-01` 再计算。既有 `tryNormalizeCustomRange`、`monthRangeSelection` 和 phase 10 单测保持通过。
- 账务页四个模式共用同一颗期间胶囊，点开同一只抽屉，并传入 `today`。本月、本季、本年两侧是 44dp 箭头；自定义两侧留 44dp 空位，胶囊不跳动。
- 抽屉顶部是「月份选择 / 自定义时间」下划线 Tab 和关闭按钮。自定义时间有「近一月 / 近三月 / 近半年 / 近一年」。起止槽用下划线，滚轮是纯 ScrollView，行高 44。确定时按月走 `monthRangeSelection`，按日走 `tryNormalizeCustomRange`。非法日期仍在抽屉里提示。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 审查修复退出码 0。Already up to date，527ms。锁文件没有新包。初版是 510ms |
| `.\scripts\check.ps1` | 2026-12-26 审查修复文档写入前退出码 0。typecheck 通过。53 test files，216 tests，0 skip。core 29 files / 104 tests。mobile 24 files / 112 tests。密钥扫描通过。`node scripts/check-release.mjs` 通过：1.0.0 与 CHANGELOG、Dependabot 一致。写入本段后再次执行，退出码 0，测试数不变。初版是 53 files / 215 tests（core 29/103，mobile 24/112）。SQLite ExperimentalWarning 不是失败 |
| `assembleRelease` | 2026-12-26 审查修复退出码 0。`BUILD SUCCESSFUL in 45s`。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 9788ms，3181 modules。初版是 45s，Bundled 9440ms |
| 本地安装包 | 审查修复后 `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83977809 字节。SHA-256 `5E3B99D4700B6683CDDDC31F7FD3F3B3797A26AE21B07162ED297FD179D4DE00`。初版是 83977133 字节，SHA-256 `818F1767090B7E3BF8C84DDD5C3F47C9A27104EBB7FA915773CAD1DA050149BF` |
| bundle / badging | 审查修复后 zip 含 `assets/index.android.bundle`，长度 4104052。初版是 4103376。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |
| 真机目测 | 事实：待真机实操。状态 FAIL |
| M-11 恢复演练 | 事实：待真机实操。状态 FAIL |

Phase 11 包是 83970905 字节，SHA-256 `A781A3D66438393986A1BF393EC8DD0BA257C61F87C30F818548B5E067F9C2F3`。本切片换了本地安装包，没有把那次记录标成发布完成。
