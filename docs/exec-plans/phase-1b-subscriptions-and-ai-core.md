# Phase 1B 执行计划：订阅、月历与 AI 纯核心

状态：代码在 `feat/phase-1b-subscriptions-and-ai-core`。不自行合并。本计划只覆盖 AC-11、AC-12、AC-14、AC-15。不含 AC-13，不建 SQLite，不改 `apps/mobile/src/ui`，不发网络，不加 npm 依赖。

验收命令（仓库根目录）：`.\scripts\check.ps1`。2026-12-23 审查修复后实测退出码 0（21 test files，65 tests，0 skip）。同一次提交的 `AGENTS.md` 命令表写的是这一次。

## 口径

- 月均与全年预计先经 `currency.ts` 换成本位币，再只用 BigInt。周按 52、月按 12、季按 4、年按 1、自定义按 365 除以间隔天数。月均是全年预计除以 12，一半远离 0。
- 日期是公历 `YYYY-MM-DD`，不用 `Date.parse`。月推进记住锚点日：1 月 31 日到 2 月是 28 日或闰年 29 日，下一次仍按 31 日对齐。
- `evaluateDueRules` 只返回入账提示、草稿动作和预警，不写分录。
- 月历一趟聚合后按日 O(1) 取格。格语义只有 `danger`、`warning`、`info`，优先级从高到低，不写展示色值。传入 `workspaceId` 时只收该账本的规则。传入 `today` 时，已逾期升为 `danger`，当天到 3 天内升为 `warning`，更远的日子保持原语义，不降级。
- 个人筛选 `all | subscription | debt_and_card`。公司筛选 `all | subscription_and_fixed | ar_ap`。
- `.ics` 与 Gemini 提示词读同一份日程。金额用 `formatMinor`，不写裸分。每个 `VEVENT` 有确定性 `DTSTAMP`；有金额时在 `VALARM` 前写转义后的 `DESCRIPTION`。成功日志 `calendar_export_done` 只有 `channel` 与 `item_count`。
- PDF 超过 5 页必须选页。未选手动页时建议首页加末页，且不超过 5 页。原相对路径原样返回。
- 净资产、收支、估值、订阅月均和月历条数分别来自 `calculateAssets`、`calculateHistoricalActivity`、`recurring`、`calendarBoard`。订阅折算透传 `liveRates`。给模型的金额行是 `formatMinor`。`facts` 里的整数分留给程序断言。摘要不再算第二套。月历查询强制带上当前 `workspaceId`。
- 静态 system 是常量。本轮摘要、短编号、干净历史和用户句只放在 user 的 `<ledger_digest>`、`<short_id_map>`、`<clean_history>`、`<user_message>`。这四段的转义只在 `buildAssistantMessages` 做一次。
- 确认句全句匹配后本地回复。半截 JSON 取出已经写出的 `say`，右引号没闭合时也保留正文前缀，并丢掉末尾没写完的转义。`draftCards` 与 `actions` 为空。省略 `amountMinor` 的完整草稿卡保留，金额记 `null`。思考烧空只对本问关思考重试一次，不写永久降级。

## 文件

领域：`domain/result.ts`、`domain/recurring.ts`、`domain/calendarBoard.ts`、`domain/pdfSelection.ts`。

应用：`application/useCases/exportCalendar.ts`、`application/digest/ledgerDigest.ts`、`application/assistant/chatQuickReply.ts`、`application/assistant/streamReplyParser.ts`、`application/assistant/replyFormat.ts`。对外类型和函数从 `src/index.ts` 导出。

测试：`tests/ac11-recurring.test.ts`、`tests/ac12-calendar-export.test.ts`、`tests/ac14-pdf-selection.test.ts`、`tests/ac15-ai-harness.test.ts`。

文档：本计划、`ARCHITECTURE.md` 第 6 节与第 10 节、`AGENTS.md` 命令表、`SKILL_MAP.md`。

## 日志

`calendar_export_done` 已在 `ARCHITECTURE.md` 第 11 节。本切片只把它接到 `exportCalendar`。空 `request_id` 不记日志。不记金额、账户、名称或提示词正文。
