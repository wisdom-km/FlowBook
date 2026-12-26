# Phase 9 执行计划：UI v3 连贯性与留期级回复排版

## 口径

Phase 8 已合入 main `0dab281a3bd02e0320b7f50b204905a859f7b65c`（PR #14，合并提交，head 仍是 `4d6f268f24b27d046b6de4bb3397107f5e121a0d`）。本切片从这次 main 切出 `feat/phase-9-ui-v3-coherence-and-reply-engine`。权威设计是 `D:\flowbook-ui-stitch\v3\DESIGN_V3_CONTRACT.md`。默认 Logo 是方案 A：`logo-v3-a-fluid-f.svg`。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `packages/core/tests/architecture.test.ts` 加行。新测试在 `packages/core/tests/phase9ReplyAndPeriod.test.ts` 与 `apps/mobile/tests/phase9UiV3Contract.test.ts`。改动的 `.ts` / `.tsx` 最长是 `packages/core/src/application/digest/ledgerDigest.ts`，331 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。版本保持 1.0.0，`versionCode` 保持 2，`DB_SCHEMA_VERSION` 保持 2。不打 tag，不发 GitHub Release。PR #18 保持 OPEN。

真机目测与 M-11 恢复演练都没有做。事实：待真机实操。状态 FAIL。

## 行为

- 启动图标背景铺满 0..108，没有圆角留灰。前景流纹 F、中横与四芒星的路径端点落在 27..81。中横路径是 `M53.5,49h12a4.5...`，圆角外沿实际水平范围是 x=49..70，不侵入 x=45 的白色竖杆，并带 `#FF99F6E4` 到 `#FF2DD4BF` 的线性渐变。侧栏 `AppMark` 用同一几何，颜色走主题，不写十六进制。
- 底栏仍是 Sparkles、ReceiptText、Layers、Wallet 四枚线性图标。选中态是 56×30、圆角 15 的 `theme.primary` 胶囊，图标 `theme.onPrimary`、20、线宽 2，文字 11px、字重 700。未选中保留同尺寸透明占位。底部 inset 继续用 `theme.dock` 铺满。
- `ScreenTopBar` 高 48，左右槽各 76。AI、流水日历、个人账务、公司账务、资产五处共用。流水列表本身不画顶栏。日历态右侧是「回今天」，明细态是同宽透明占位。
- 七个币种徽标在 `ui/tokens/currencyPalette.ts`。资产页折合主币与分币种共用 `minHeight: 58` 的卡片行。
- `summarizePersonalPeriod` 支持 month、quarter、year、custom_month。跳过 void、已冲销和坏账，退款冲减对应分类，忽略转账与借贷。个人账务页在顶栏下切换期间，并给出支出分类占比。
- 回复解析增加 spacer，识别 `· ` / `• `、`1、` / `1)`、`>` / `＞` / `提示:`，以及短标题。分隔线先用原始 `trim()` 判定，`***` 不会被剥成空行。有序列表保留每条真实序号。`stripDanglingStars` 去掉流式未闭合星号。气泡在 `live === true` 时仍走 `ReplyBlocks`。标题和引用行内加粗走 `RichLine`。纵轴段落不加无条件 `flex: 1`。展开思考链或草稿卡时，在渲染提交后的 `useEffect` 里调用 `onLayoutExpand`。首页发送和展开都会把 `awayFromTail` 复位，再用双帧 `requestAnimationFrame` 滚到底。列表底部留 16px 锚点。
- 发对话前读取与资产页相同的 `liveRates`，并传入当月 `accrualPeriod`。摘要增加 `expense_by_category`、`holdings_by_currency` 和最多 15 笔近期流水。分币种汇总与占比由 `summarizeCurrencyHoldings` 用整数计算，负债取负，隐藏金额时占比显示 `**%`。近期流水跳过隐藏过渡户，优先真实资产或负债账户，并带上描述。退款按同账本原分录的当前分类归集。系统提示要求结论先行、一项一行、底部提醒用 `>`。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 审查修复退出码 0。Already up to date，517ms。锁文件没有新包。初版同日是 518ms |
| `.\scripts\check.ps1` | 2026-12-26 审查修复文档写入前退出码 0。typecheck 通过。48 test files，202 tests，0 skip。core 27 files / 98 tests。mobile 21 files / 104 tests。密钥扫描通过。`node scripts/check-release.mjs` 通过：1.0.0 与 CHANGELOG、Dependabot 一致。SQLite ExperimentalWarning 不是失败。初版文档写入后是 48 files / 199 tests（core 27/96，mobile 21/103） |
| `assembleRelease` | 2026-12-26 审查修复退出码 0。`BUILD SUCCESSFUL in 1m 43s`。383 actionable tasks：36 executed，347 up-to-date。Android Bundled 10602ms，3177 modules。初版是 `BUILD SUCCESSFUL in 1m 55s`，10144ms，3176 modules |
| 本地安装包 | `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83956437 字节。SHA-256 `DDF5CB2F504CDF9434EC38C463C39712A5B7EB1F30B169EDB66AB5CA8F173F57`。初版包是 83953892 字节，SHA-256 `BDDFA132026382FDB368A7C8C1FEFF5BD07EF9CBEEAEE8218D2D828B783B308E` |
| bundle / badging | zip 含 `assets/index.android.bundle`，长度 4082680。初版 bundle 是 4080724。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |
| 真机目测 | 事实：待真机实操。状态 FAIL |
| M-11 恢复演练 | 事实：待真机实操。状态 FAIL |

Phase 8 审查修复包是 83936576 字节，SHA-256 `060A22564266999BC0995EA4507E9044E5B3F5FF888A0899F0151F2B2F3080A3`，bundle 4063984。本切片换了本地安装包，没有把那次记录标成发布完成。
