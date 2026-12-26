# Phase 10 执行计划：汇率不再堵住对话、回复贴底、Dock 圆角、个人区间

## 口径

Phase 9 已合入 main `ae4e1ee2c72acb769a2e991901294b192d97769a`。本切片从这次 main 切出 `feat/phase-10-ai-speed-scroll-range-and-dock`。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `architecture.test.ts` 加行。新测试在 `packages/core/tests/phase10CustomRange.test.ts` 与 `apps/mobile/tests/phase10UxAndSpeedContract.test.ts`。审查收口后，改动的 `.ts` / `.tsx` 最长是 `apps/mobile/tests/phase10UxAndSpeedContract.test.ts`，361 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。版本保持 1.0.0，`versionCode` 保持 2，`DB_SCHEMA_VERSION` 保持 2。新 PR 保持 OPEN。不打 tag，不发 GitHub Release。

真机目测与 M-11 恢复演练都没有做。事实：待真机实操。状态 FAIL。

## 行为

- 公开汇率超时从 10 秒改为 3.5 秒。超时使用 `AbortController` 中止请求并拒绝。生产 `fetchFn` 把 `signal` 传给 `globalThis.fetch`。`failureCooldownMs` 默认 0，既有失败用例仍每次打到网络。生产装配传入 `300_000`，同一币对失败后 5 分钟内只走内存回退，不把 `source: "fallback"` 写入 SQLite。
- 对话发送改为同步 `cachedRatesFor`：先读当天缓存，再读该账本该币种 `source != 'fallback'` 的最近一条，都没有就用内置回退表。有外币且当天未命中时，`refreshRatesInBackground` 在后台调用 `liveRatesFor`。失败记一次 `fx_rate_fallback`，字段只有 `cause=offline`、账本本位币和 `http_status=null`，不写异常原文、金额或汇率。`liveTable` 复用同一份外币列表。
- AI 首页消息列表改为 `ScrollView`。只有用户正在拖拽时，`onScroll` 才按底部间隙大于 48 写下 `awayFromTail`。松手总是结束拖拽；惯性开始时重新标成拖拽，惯性结束再按最终间隙更新并结束拖拽。回复落地只在没有离开底部且没有拖拽时贴底。内容变高、发送、流式增字和展开时，只要没有离开底部且没有拖拽，就 `scrollToEnd({ animated: false })`。列表底部留白 24。
- 底栏胶囊改为 52×30、圆角 10、`overflow: "hidden"`。选中与未选中都显式传入 `backgroundColor`，未选中是 `transparent`，并用 `on` / `off` 的 `key` 让 Android Fabric 重画圆角。四枚线性图标、字重和底部 inset 不变。
- 个人期间增加 `custom_range`。`tryNormalizeCustomRange` 对非法日期返回 `null`，`normalizeCustomRange` 仍抛错以兼容旧测试。`monthRangeSelection` 在起止颠倒时对调整月，例如 2026 年 6 月到 2 月得到 `2026-02-01` 至 `2026-06-30`。精确到日的标题是 `2026.01.30 – 2026.12.05`，短标题是 `自定义区间`。整月区间仍用年月标题。`custom_month` 保留。个人账务第四段是「自定义」，标题胶囊可再打开抽屉，月/季/年才显示左右箭头。抽屉分「按月区间」和「精确日期」，按月应用走 `monthRangeSelection`，精确日期无效时在抽屉内提示，主体放在最高 520 的 `ScrollView` 里。热区至少 44。分段控件默认视觉高度回到 36，抽屉内显式传入 44。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 审查收口退出码 0。Already up to date，538ms。锁文件没有新包。初版是 804ms |
| `.\scripts\check.ps1` | 2026-12-26 审查收口退出码 0。typecheck 通过。50 test files，210 tests，0 skip。core 28 files / 102 tests。mobile 22 files / 108 tests。密钥扫描通过。`node scripts/check-release.mjs` 通过：1.0.0 与 CHANGELOG、Dependabot 一致。初版是 50 files / 209 tests（core 28/101，mobile 22/108）。写入本段计数后再次执行，退出码 0，测试数不变。SQLite ExperimentalWarning 不是失败 |
| `assembleRelease` | 2026-12-26 退出码 0。`BUILD SUCCESSFUL in 53s`。383 actionable tasks：23 executed，360 up-to-date。Android Bundled 10673ms，3178 modules |
| 本地安装包 | `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83969437 字节。SHA-256 `78737AF2F4413A0EE0C95CB5E36DD974FD4B8DAEF00C433CC26AB8BCB2B09881` |
| bundle / badging | zip 含 `assets/index.android.bundle`，长度 4095680。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |
| 真机目测 | 事实：待真机实操。状态 FAIL |
| M-11 恢复演练 | 事实：待真机实操。状态 FAIL |

Phase 9 审查修复包是 83956437 字节，SHA-256 `DDF5CB2F504CDF9434EC38C463C39712A5B7EB1F30B169EDB66AB5CA8F173F57`，bundle 4082680。本切片换了本地安装包，没有把那次记录标成发布完成。
