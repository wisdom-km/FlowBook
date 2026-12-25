# Phase 7 执行计划：助手纯文本回复与 Stitch v2 八屏布局

## 口径

Phase 6 已合入 main `36c1b1207b129cec88a1ff63e5c3ee1a830aa07c`（PR #12，普通合并，功能分支保留）。本切片从该提交切出 `feat/phase-7-ai-reply-fix-and-stitch-v2-fidelity`。不新增 npm 依赖。不改 `packages/core` 的 `formatMinor`（仍输出 `CNY 12.34`）。不改 `tokens.ts` 里既有 `color` 对象。不把十六进制色值写进 `ui/tokens/` 之外。不使用 `fontWeight: "600"`。不建 `utils` / `helpers`。改动的 `.ts` / `.tsx` 不超过 400 行。`architecture.test.ts` 仍是 399 行。不弹回 `stash@{0}`。不提交 `*.apk` 或 `/apk/`。PR 保持 OPEN，不自行合并。

本切片按 `debug-with-logs`、`llm-chat-harness`、`vibe-coding-loop` 做。视觉结构对照 `D:\flowbook-ui-stitch\v2` 的 01、02、03、04、05、07、08、16。像素对照和真机安装仍未核实。

## 根因

真机连续发送「你好」三次。日志请求号 `req_1798137413782_122`、`req_1798137413782_142`、`req_1798137413782_240` 都记下 `http_status=200`、`finish_reason=stop`、`out_chars=88/68/28`、`drop=null`。界面上三条助手气泡是空的。

`ASSISTANT_SYSTEM` 要求自然中文或 Markdown。`unpackAssistantReply()` 对整段做 `JSON.parse`。非 JSON 抛出 `SyntaxError` 后走 `closedSay()`。正则找不到 `"say"` 就返回空字符串。网关正文被丢掉，空字符串仍被当成成功消息。

先写 `packages/core/tests/phase7ReplyUnpack.test.ts`。在旧逻辑上 3 条都失败：纯文本 `truncated` 为 true；json 围栏解不开；`{}` 的 `runAssistantTurn` 仍是成功。修复后再跑，这 3 条和既有 AC-15 截断用例通过。

## 行为

- `unpackAssistantReply` 先 trim。整段包在 json 或普通代码围栏里时，先取围栏内文。不以 `{` 开头的中文或 Markdown 原样作为 `say`，`truncated` 为 false，草稿卡和动作为空。以 `{` 开头且 `JSON.parse` 成功时，字符串 `say` 照用；没有 `say` 但有合法草稿卡时给一句「请确认这笔记账草稿。」。确为截断 JSON 时仍走 `closedSay`，`truncated` 为 true，草稿卡和动作为空，不执行半截写动作。
- `runAssistantTurn` 在解包之后，若 `say` 去空白后为空且没有草稿卡，记已有事件 `ai_request_empty`，返回 `assistant_empty`。不把空字符串当成功消息。网关正文本身为空的旧检查仍在解包之前。
- `ASSISTANT_SYSTEM` 写明双模：普通问答、查账、寒暄直接输出自然中文；只有用户明确要求记一笔并要确认草稿卡时，才输出单个 JSON 对象。静态规则不含本轮账本数据。
- `storedTurns` 跳过空白助手回合。`sendAssistantMessage` 在任何 `await` 之前把用户回合写入内存线程。首页发送后立刻 `onChange()`，等待时用左对齐助手气泡显示流式正文或「正在思考…」。助手气泡在块为空但正文非空时直接渲染正文。
- Android 开关统一为 `FlowSwitch`：关闭轨道 `theme.border`，打开轨道 `theme.primary`，圆钮固定 `theme.onPrimary`。设置、添加账户、冷启动、账户详情、识票确认都改用它。
- `SegmentedControl` 用于流水「明细 | 日历」、资产「折合主币 | 分币种」、思考强度、手动记账 5 类、借贷与垫付。`MoneyText` 可传 `align`，缺省仍是 hero 居中、其余右对齐。hero 字号 36，新增 metric 20。三字银行简称改为 10，并加水平内边距 2。
- 资产页收成一张主卡：净资产标题与眼睛同一行，大数字，分段器，汇率小字，折合主币横向小卡或分币种右对齐金额。外币折合在金额下方。本位币不重复 `≈`。主卡底部是总资产、总负债、总借入、总借出。空分组收成一行 `0.00`，不再铺「这一层还没有账户」。汇率文案最多 4 位小数，至少 2 位。添加账户的分组文案「应收」改为「借出」，领域 id 仍是 `receivable`。

## 测试

`packages/core/tests/phase7ReplyUnpack.test.ts` 3 条，0 skip。`apps/mobile/tests/phase7FidelityContract.test.ts` 2 条，0 skip：问候「你好」在网关返回前已能看到用户气泡，助手正文是非空中文；空白助手历史被滤掉；`moneyTextAlign("body", "left")` 为 left，hero 缺省居中且字号 36；`FlowSwitch` 与 `SegmentedControl` 导出符合约定；添加账户源码不再出现「应收」。

## 命令

| 项 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 2026-12-25 退出码 0。Already up to date，587ms |
| `.\scripts\check.ps1` | 2026-12-25 退出码 0。44 test files，176 tests，0 skip。core 25 files / 88 tests。mobile 19 files / 88 tests。密钥扫描通过 |
| `assembleRelease` | 2026-12-25 退出码 0。`BUILD SUCCESSFUL in 51s`。只跑 Release。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk` |
| 本地安装包 | `D:\FlowBook\apk\流记-release.apk` 与 `app-release.apk` 都是 83919380 字节。Phase 6 规格收口包是 83909904 字节 |
| bundle / 名称 | zip 含 `assets/index.android.bundle`（4046824 字节）。`aapt dump badging`：`application-label:'流记'`，`package: name='io.github.wisdomkm.flowbook'` |
| Git | `git ls-files "*.apk"` 为空。`git check-ignore -v` 命中根 `.gitignore` 第 25 行 `/apk/` |

真机安装与像素对照未核实。M-10 第 5 条和 M-11 仍未通过。本计划不把切片说成完成。

## 审查修复

独立双轴审查之后，在同一分支继续改，PR #13 保持 OPEN。

- 未闭合的 json 代码围栏按截断 JSON 处理：`truncated` 为 true，能取出的 `say` 留下，草稿卡和动作为空。普通 Markdown 代码块仍原样返回。合法 JSON 没有 `say` 但有草稿卡时，用「请确认这笔记账草稿。」并保留卡片。空回复的两次日志收成 `rejectEmpty`。
- 当日收支改为 `summarizeDayFlow`。跳过已冲销和冲销分录。退款冲减支出，不记成收入。转账和借贷不计入。界面 0 元显示 `0.00`。跨币种副行用 `row.flowSign`。
- 资产分组小计用 `totalMinor` 走 `formatNumberOnly`，带千分位。账户副行用 `cardLast4`。币种圆标使用 ¥ / H / $ / € / £ / S。汇率行使用 `tabularNums`。眼睛热区四边 14。
- 添加账户的币种、分层、计入净资产和保存按钮收进同一张自定义账户卡片。搜索框和筛选热区至少 44。
- 发送失败或异常会清掉等待态。流式正文若是 JSON 或围栏，只显示已解出的 `say`。去掉未使用的 `fontSizeOverride`。账务指标使用 `size="metric"`。
- Android 用已有 `WindowCompat` 做真 Edge-to-Edge，并关闭导航栏对比度强制。Dock 图标 24，Tab 行最小高度 58，底部同色延伸 `insets.bottom`。全屏层含底部安全区。侧栏铺到物理顶边和底边。

审查修复后的命令结果写在下面，以实测为准。

| 项 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 2026-12-25 审查修复退出码 0。Already up to date，519ms |
| `.\scripts\check.ps1` | 2026-12-25 审查修复退出码 0。44 test files，179 tests，0 skip。core 25 files / 90 tests。mobile 19 files / 89 tests。密钥扫描通过 |
| `assembleRelease` | 2026-12-25 审查修复退出码 0。`BUILD SUCCESSFUL in 1m 49s`。只跑 Release。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。`apk/流记-release.apk` 与 `app-release.apk` 都是 83921444 字节。zip 含 `assets/index.android.bundle`（4048852 字节）。`aapt dump badging`：`application-label:'流记'`，包名 `io.github.wisdomkm.flowbook`。`git ls-files "*.apk"` 为空，`.gitignore` 第 25 行 `/apk/`。同日首交是 51s、83919380 字节、bundle 4046824 字节 |

## 真机修复

同一分支继续改，PR #13 保持 OPEN。

- 生物识别开放态不再给整棵子树加 12px 内边距。Dock 与侧栏可以贴到物理屏幕边。
- 资产、个人账务和公司账务的指标标签与数字居中。
- 助手气泡四角 16px。思考正文进入界面和会话记录，不进入 logger。流式占位显示「思考中…」或已展开的思维链。
- 侧栏分组与会话条收紧间距，会话圆角 14。日历星期与日期按列对齐。
- `VALUATION_PRESETS` 提供黄金、定投、股票、期权、定期、数字资产和固定资产。`BANK_PRESETS` 仍是 34 项。添加页用分段控件切换银行与估值。

| 项 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 2026-12-25 真机修复退出码 0。Already up to date，505ms |
| `.\scripts\check.ps1` | 2026-12-25 真机修复退出码 0。44 test files，181 tests，0 skip。core 25 files / 91 tests。mobile 19 files / 90 tests。密钥扫描通过 |
| `assembleRelease` | 2026-12-25 真机修复退出码 0。`BUILD SUCCESSFUL in 45s`。只跑 Release。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。`apk/流记-release.apk` 与 `app-release.apk` 都是 83929296 字节。zip 含 `assets/index.android.bundle`（4056704 字节）。`aapt dump badging`：`application-label:'流记'`，包名 `io.github.wisdomkm.flowbook`。`git ls-files "*.apk"` 为空，`.gitignore` 第 25 行 `/apk/`。同日审查修复是 1m 49s、83921444 字节、bundle 4048852 字节 |
