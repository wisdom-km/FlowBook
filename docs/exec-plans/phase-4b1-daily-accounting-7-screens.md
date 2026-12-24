# Phase 4B-1 执行计划：日常记账与账务核心 7 屏

## 口径

Phase 4A 已合入 main `e7724534da3064cafcd4cb31a603e90e11f0d9be`。本切片从该提交切出 `feat/phase-4b1-daily-accounting-7-screens`，只做 06、07、08、09、10、12、13，以及这些屏用到的装配层和一条契约测试。

不新增 npm 依赖。不实现 11、14、15、16、17、18。不做会计 Excel、ZIP 导出、生物识别锁和字体文件打包。不跑 `expo prebuild`，不改 `apps/mobile/android/`。PR 保持打开，不自行合并。

HTML 只作结构参考。运行时没有 WebView，没有 CDN。没有麦克风按钮，语音走系统输入法。金额在装配层用整数字符串解析，不使用 `parseFloat`。

## 装配

控制器仍是薄门面。新能力在同目录按职责拆开，再展开到 `createAppController`：

| 模块 | 职责 |
| --- | --- |
| `ledgerQuery.ts` | 按当前账本搜索描述、按类型筛选，并读出单笔详情与每一行的 `exchangeRateE6`。汇率用整数 e6 拼成 `整数.六位`，不做浮点近似 |
| `entryOps.ts` | 改描述/分类、恢复最初记下的建议、部分退款（`postRefund`）、红字冲销（`voidEntry`）。已冲销或已封账返回可读错误。分类编号必须是当前账本 `categories` 里的 id，空表示不挂分类目录 |
| `hubRead.ts` | 个人本月支出/净支出/收入、订阅月均与年化、试用截止与 To Cancel。公司营收/费用/净利、缺票、待审、未结应收应付、月度封账 |
| `manualEntry.ts` | `standard` / `transfer` / `lending` / `borrowing`。跨币种时用实扣金额调用 `inferExchangeRateE6`，再交给 `postStandard` 或 `postTransfer` 锁定 |
| `accountOps.ts` | 账户余额、绑卡订阅、计入净资产、流动账户 `reconcileBalance`、估值 `updateValuationBalance`、非流动账户 `correctOpeningBalance` |
| `lendingOps.ts` | 借出/借入剩余、分批 `postRepayment`、`postBadDebt`、多笔 `settleLinks` |
| `dailyBooks.ts` | 把上面的函数收成控制器方法，并记住入账时的描述。后改描述不会覆盖最初建议 |

`journal_entries.category_id` 外键指向 `categories`。手动入账把分类账户记在分录行上，目录分类先记空。恢复建议只恢复当时记下的描述和目录分类，不改金额行。

缺票数来自 `attachments` 的只读查询：公司支出且未冲销、又没有附件行。本切片没有附件写入，所以每笔公司支出都会计入缺票。

没有新的日志事件。沿用 `entry_saved`、`entry_rejected`、`entry_voided`、`reconcile_done`、`settlement_done`、`period_locked`、`settings_saved`。字段里不写金额、描述、卡号或提示词。

## 7 屏对照

| 稿 | 屏 | 对照到的结构 | 实测行为 | 未核实 |
| --- | --- | --- | --- | --- |
| 06 | `LedgerStreamScreen.tsx` | 搜索、类型胶囊、按日白卡、右对齐金额、冲销/退款/垫付徽章 | 「明细」渲染真实流水。点整行进入 07。隐私小眼睛为 `****` | 与 `preview.png` 的像素差 |
| 07 | `EntryDetailScreen.tsx` | 金额、币种、锁定汇率、日期、账期、状态、退款、红字冲销 | 汇率展示 e6 文本。改描述后可恢复最初建议。冲销有二次确认。已冲销或已封账置灰 | 真机确认抽屉 |
| 08 | `FinanceHubPersonalScreen.tsx` | 本月支出/净支出/收入、订阅雷达、试用与 To Cancel | 个人态替换「账务」Tab。月均和年化与核心函数一致。15、16 写明 Phase 4B-2，不是报错 | 像素 |
| 09 | `FinanceHubCompanyScreen.tsx` | 深靛蓝标题、暖金「公司」、营收/费用/净利、缺票与待审、封账 | 公司态替换「账务」Tab。封账后 `isPeriodLocked` 为真。13 进入垫付。打包给会计写明 Phase 4C | 像素 |
| 10 | `ManualEntryFormScreen.tsx` | 支出/收入/转账/借出/借入、快捷模板、账户、日期、金额、实扣汇率 | 替换 4A 临时记一笔。跨币种预览与入账汇率一致。离线可用。没有麦克风按钮 | 系统输入法语音 |
| 12 | `AccountDetailScreen.tsx` | 余额、尾号、`BankBadge`、计入净资产、校准抽屉、绑卡订阅、近期流水 | 从 05 点账户整行进入。校准后余额等于输入，本月支出不变。估值直接改余额 | 像素 |
| 13 | `LendingAdvanceDetailScreen.tsx` | 本金/已还/剩余、分批还款、转坏账、垫付多选核销 | 从 05 的总借入/总借出，或从 09 进入。还款减少剩余。坏账减少净资产。多笔垫付一次结清两边 | 像素 |

04 的「导出日历」仍是「导出日历抽屉将在 Phase 4B 接入（15 屏）」。15 屏本身留在 Phase 4B-2。

## 实测

- 环境：Windows，Node v24.13.0，pnpm 10.33.2，Vitest 5.1.2。未跑真机，未跑 `expo prebuild`，未改 `apps/mobile/android/`，未发真实外网，未跑 `pnpm audit`。
- `.\scripts\check.ps1` 2026-12-24 退出码 0。`packages/core` 24 files / 85 tests。`apps/mobile` 12 files / 51 tests。合计 36 files / 136 tests，0 skip。密钥扫描通过。
- `apps/mobile/tests/phase4b1Daily7Contract.test.ts` 5 个用例，无 skip：流水筛选、部分退款不增加收入、红字冲销一次、封账后禁止冲销和修改；个人订阅月均/年化与试用、To Cancel 同核心一致，公司缺票与待审后封账；跨币种实扣锁定 `inferExchangeRateE6`，借出不进入本月支出；计入净资产立即改变净资产，校准不改变本月支出，估值改为输入余额，绑卡月均一致；分批还款、转坏账、两笔垫付一次 `settleLinks`。
- 单文件物理行数都不超过 400。契约文件 392 行。
- 像素对照、真机点击、70ms 顺滑、`pnpm audit` 和 M-10 未核实。本 PR 未经独立双轴审查，M-07 未过审。
