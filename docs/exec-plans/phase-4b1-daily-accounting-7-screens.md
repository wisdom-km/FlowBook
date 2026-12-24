# Phase 4B-1 执行计划：日常记账与账务核心 7 屏

## 口径

Phase 4A 已合入 main `e7724534da3064cafcd4cb31a603e90e11f0d9be`。本切片从该提交切出 `feat/phase-4b1-daily-accounting-7-screens`，只做 06、07、08、09、10、12、13，以及这些屏用到的装配层和一条契约测试。

不新增 npm 依赖。不实现 11、14、15、16、17、18。不做会计 Excel、ZIP 导出、生物识别锁和字体文件打包。不跑 `expo prebuild`，不改 `apps/mobile/android/`。独立审查针对首交 `c168b5325a00b48923736ee7e7fc7e7c298d9aa5`。审查修复不是第二次独立审查。合入只在本地 `check.ps1` 与远端必需检查 `check` 都绿、且已有书面批准之后进行，不删除功能分支。

HTML 只作结构参考。运行时没有 WebView，没有 CDN。没有麦克风按钮，语音走系统输入法。金额在装配层用整数字符串解析，不使用 `parseFloat`。

## 装配

控制器仍是薄门面。新能力在同目录按职责拆开，再展开到 `createAppController`：

| 模块 | 职责 |
| --- | --- |
| `ledgerQuery.ts` | 按当前账本搜索描述、按类型筛选，并读出单笔详情与每一行的 `exchangeRateE6`。汇率用整数 e6 拼成 `整数.六位`，不做浮点近似 |
| `entryOps.ts` | 改描述/分类、恢复最初记下的建议、部分退款（`postRefund`）、红字冲销（`voidEntry`）。退款只接受 `entryKind === "standard"` 且 `categoryKind === "expense"`。已冲销或已封账返回可读错误。分类编号必须是当前账本 `categories` 里的 id，空表示不挂分类目录 |
| `hubRead.ts` | 个人本月支出/净支出/收入、订阅月均与年化、试用截止与 To Cancel。公司营收/费用/净利、缺票、待审、未结应收应付、月度封账。缺票不计 `refund` 与 `void` |
| `manualEntry.ts` | `standard` / `transfer` / `lending` / `borrowing`。写入前用 `parseIsoDate` 拒绝非法日期，并拒绝空白描述。跨币种时用实扣金额调用 `inferExchangeRateE6`，再交给 `postStandard` 或 `postTransfer` 锁定 |
| `accountOps.ts` | 账户余额、绑卡订阅（月均口径是 `workspace.baseCurrency`）、计入净资产、流动账户 `reconcileBalance`、估值 `updateValuationBalance`、非流动账户 `correctOpeningBalance`。流动资金校准的对手账户必须同币种、未归档，且 `includeInNetWorth === false`。没有这种调整账户时返回错误，不改任何账户 |
| `lendingOps.ts` | 当前账本的借出/借入剩余、分批 `postRepayment`、`postBadDebt`、多笔 `settleLinks`。`loans` 只读当前 `workspace.id`。垫付仍同时读个人和公司 |
| `dailyBooks.ts` | 把上面的函数收成控制器方法，并记住入账时的描述。后改描述不会覆盖最初建议。成功且不带净资产数字的 `PostOutcome` 走 `invoicePost.ts` 的 `postedOutcome` |

`journal_entries.category_id` 外键指向 `categories`。手动入账把分类账户记在分录行上，目录分类先记空。恢复建议只恢复当时记下的描述和目录分类，不改金额行。

缺票数来自 `attachments` 的只读查询：公司支出标准单、未冲销、又没有附件行。`entryKind` 为 `refund` 或 `void` 的不计入。本切片没有附件写入，所以每笔未冲销的公司支出标准单都会计入缺票。

没有新的日志事件。沿用 `entry_saved`、`entry_rejected`、`entry_voided`、`reconcile_done`、`settlement_done`、`period_locked`、`settings_saved`。字段里不写金额、描述、卡号或提示词。

## 7 屏对照

| 稿 | 屏 | 对照到的结构 | 实测行为 | 未核实 |
| --- | --- | --- | --- | --- |
| 06 | `LedgerStreamScreen.tsx` | 搜索、类型胶囊、按日白卡、右对齐金额、冲销/退款/垫付徽章 | 「明细」渲染真实流水。点整行进入 07。隐私小眼睛为 `****` | 与 `preview.png` 的像素差 |
| 07 | `EntryDetailScreen.tsx` | 金额、币种、锁定汇率、日期、账期、状态、退款、红字冲销 | 汇率展示 e6 文本。改描述后可恢复最初建议。冲销有二次确认。已冲销或已封账置灰 | 真机确认抽屉 |
| 08 | `FinanceHubPersonalScreen.tsx` | 本月支出/净支出/收入、订阅雷达、试用与 To Cancel | 个人态替换「账务」Tab。月均和年化与核心函数一致。15、16 写明 Phase 4B-2，不是报错 | 像素 |
| 09 | `FinanceHubCompanyScreen.tsx` | 深靛蓝标题、暖金「公司」、营收/费用/净利、缺票与待审、封账 | 公司态替换「账务」Tab。封账后 `isPeriodLocked` 为真。13 进入垫付。打包给会计写明 Phase 4C | 像素 |
| 10 | `ManualEntryFormScreen.tsx` | 支出/收入/转账/借出/借入、快捷模板、账户、日期、金额、实扣汇率 | 日期默认当天。收付户优先流动且计入净资产，对方账户优先不计入净资产。空日期、非法日期和空白描述拒绝入库。跨币种预览与入账汇率一致。没有麦克风按钮 | 系统输入法语音 |
| 12 | `AccountDetailScreen.tsx` | 余额、尾号、`BankBadge`、计入净资产、校准抽屉、绑卡订阅、近期流水 | 余额和流水用账户原币种。订阅月均用 `baseCurrency`。校准只动不计入净资产的同币种调整账户，另一张真实银行卡余额不变 | 像素 |
| 13 | `LendingAdvanceDetailScreen.tsx` | 本金/已还/剩余、分批还款、转坏账、垫付多选核销 | 借贷列表只含当前账本。还款收款户只要流动且计入净资产。转坏账抽屉预填剩余未结金额。垫付仍跨个人与公司一次结清 | 像素 |

04 的「导出日历」仍是「导出日历抽屉将在 Phase 4B 接入（15 屏）」。15 屏本身留在 Phase 4B-2。

## 实测

- 环境：Windows，Node v24.13.0，pnpm 10.33.2，Vitest 5.1.2。未跑真机，未跑 `expo prebuild`，未改 `apps/mobile/android/`，未发真实外网，未跑 `pnpm audit`。
- 首交 `.\scripts\check.ps1` 2026-12-24 退出码 0（36 files / 136 tests / 0 skip；core 24/85，mobile 12/51）。审查修复后同日再次退出码 0。`packages/core` 24 files / 85 tests。`apps/mobile` 12 files / 52 tests。合计 36 files / 137 tests，0 skip。密钥扫描通过。
- `apps/mobile/tests/phase4b1Daily7Contract.test.ts` 6 个用例，无 skip。原 5 个仍覆盖流水、退款不增加收入、冲销一次、封账、订阅预警、跨币种汇率、借出不进月支出、净资产开关、估值、绑卡月均、分批还款、坏账和垫付结清。审查回归打中旧逻辑：第二张计入净资产的银行卡在校准后余额不变且净资产只随被校准账户变化；美元账户详情 `currency` 为 USD、`baseCurrency` 为 CNY，订阅月均与本位币折算一致；公司账本的借贷列表不含个人借出；空日期、`2026-02-31` 和空白描述不写 SQLite；收入单退款被拒绝；把退款行改成支出分类后缺票仍只计真实支出单据。
- 单文件物理行数都不超过 400。契约文件 386 行。成功结果共用 `postedOutcome`。`lendingOps.ts` 不再导入未使用的 `nativeBalance`。
- 像素对照、真机点击、70ms 顺滑、`pnpm audit` 和 M-10 未核实。独立双轴审查只覆盖首交 `c168b5325a00b48923736ee7e7fc7e7c298d9aa5`。审查修复提交本身没有再做一次独立审查。
