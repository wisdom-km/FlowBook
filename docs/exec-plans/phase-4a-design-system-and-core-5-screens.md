# Phase 4A 执行计划：设计令牌、10 个共享组件、AppGraph 与核心 5 屏

## 口径

本切片只做四件事。06–18 不实现。会计 Excel、ZIP 导出和生物识别锁不实现。不跑 `expo prebuild`，不改 `apps/mobile/android/`。独立审查针对 `481cd0d7540a714764c64297653424389b0fb6cc`。审查修复在本地 `.\scripts\check.ps1` 与远端 `check` 都变绿之后，按书面指令普通合并，功能分支保留。修复提交本身没有第二次独立审查。

1. `apps/mobile/src/ui/tokens/tokens.ts` 按 `D:\flowbook-ui-stitch\DESIGN.md` 第 2、3 节写入 21 个语义色、圆角、Bold 700、等宽数字和 `MIN_TOUCH_TARGET = 44`。`FontPreference` 默认 `system_inter`。两种偏好目前都返回 `undefined`，避免引用尚未打包的 Noto 文件。静态字体留 Phase 4C。
2. 10 个共享组件在 `apps/mobile/src/ui/components/`，只用 StyleSheet 和令牌。可点控件的最小边不小于 44，或由行组件补齐热区。
3. `apps/mobile/src/composition/appGraph.ts` 是手机进程里唯一把 SQLite、滚动日志、网关、汇率和聊天状态接到一起的根。未配置 Key 时网关为 null，控制器仍能启动。Node 测试只构造 `createAppController`，不 import `appGraph.ts`。
4. 核心 5 屏是原生视图。HTML 只作结构参考。没有 WebView，没有运行时 CDN。

## 新增依赖评估

| 依赖 | 用途 | 许可证 | 体积（未压缩字节） | 替代方案 |
| --- | --- | --- | --- | --- |
| `lucide-react-native@1.96.0`（`apps/mobile` 的 `^1.96.0`） | 底栏 4 个 1.75px 线性图标：`Sparkles`、`ReceiptText`、`Layers`、`Wallet`。资产页小眼睛用 `Eye` / `EyeOff` | ISC（包内 `package.json`。任务说明写 MIT；ISC 是 Lucide 的宽松许可证，不是闭源） | 35,383,830 | `@expo/vector-icons` 不是这套 1.75 单色线性图标。手写 SVG 会再做一套图标库 |
| `react-native-svg@15.16.0` | `lucide-react-native` 的同行依赖，由 Expo SDK 58 安装器选定 | MIT | 3,831,327 | 白名单里没有第二套 SVG 渲染库 |
| `react-native-safe-area-context@5.11.1`（`~5.11.1`） | 边到边安全区。底栏和抽屉各自只在内层消费一次底边 | MIT | 295,668 | 手写状态栏高度在刘海上会错 |
| `expo-file-system@58.0.18`（`~58.0.18`） | 从 Expo 58 的传递依赖提升为直接依赖，让装配根能按同步 `File` / `Directory` API 构造已有的 `RollingFileLogger`。锁文件里原本就有它。不是第二套存储库 | MIT | 9,568,181 | 不提升时 pnpm 隔离让 `apps/mobile` 无法 import。不改用另一套文件系统库 |

没有引入 WebView、运行时 CDN、闭源 Apple 字体、非 SIL OFL 1.1 品牌字体，也没有第二套状态、HTTP 或数据库库。`pnpm audit` 未跑。

## 10 个共享组件

| 文件 | 职责 |
| --- | --- |
| `WorkspacePill.tsx` | 顶栏账本胶囊。个人墨青，公司深靛蓝加暖金「公司」 |
| `FlowTabBar.tsx` | 4 Tab。键盘弹起时隐藏 |
| `FlowBottomSheet.tsx` | 顶两角 24px。底边贴屏，安全区只垫在内层 |
| `GroupedCard.tsx` | 白卡 16px 加 1px 边。`ListRow` 只用 `minHeight` |
| `SemanticBadge.tsx` | 浅底、同色 Bold 700、可选圆点 |
| `BankBadge.tsx` | 32px 圆形缩写。品牌色复用已有语义色。开源 SVG 留 Phase 4C |
| `MoneyText.tsx` | `formatMinor`，`tabular-nums`，默认 `color.ink`。`hero` 为 32px 居中 Bold 700，`section` / `body` 右对齐。隐藏时为 `****` |
| `CalendarGrid.tsx` | 周一网格。5 周月 35 格，6 周月 42 格。今日和标注格都用 `radius.calendarDay`（12） |
| `AiBubble.tsx` | 16px 气泡、`ReplyBlocks` 六种块、超过 4 张草稿卡折叠 |
| `FlowButtons.tsx` | 主次按钮最小高度 48 的胶囊。空文案不占位 |

## 核心 5 屏对照

| 稿 | 屏 | 已接到控制器的行为 | 未做 |
| --- | --- | --- | --- |
| 01 / 02 | `AiHomeScreen.tsx` | 居中胶囊、手动记一笔、行动条、气泡、按账本草稿、程序滚底与手指拖动分开。切换账本时用控制器草稿重写输入框。发送和手指滚动收起键盘。程序滚底不收起 | 真机键盘和 70ms 顺滑未核实。70ms 节流仍在 Phase 3 网关 |
| 02 | `WorkspaceSwitchSheet.tsx` | 打开后才请求切换。必须再点确认。提示草稿与筛选按账本分开 | 真机抽屉手势未核实 |
| 03 | `AiConfirmInvoiceScreen.tsx` | 预览说明在图外。「点击放大」不盖住预览正文。税额不平禁用确认。公司态有公私垫付开关。入账成功后按 `cardId` 移出建议、待确认队列和气泡。同一张卡再确认直接拒绝 | 票据字节不进对话。预览是说明文字，不是真图 |
| 04 | `LedgerCalendarScreen.tsx` | 月份、明细/日历、三态筛选、12px 格、三色图例、选中日列表。6 周月保留 30/31 日 | 「导出日历」提示「导出日历抽屉将在 Phase 4B 接入（15 屏）」。逐笔明细页是 Phase 4B |
| 05 | `AssetsOverviewScreen.tsx` | 净资产、小眼睛、总资产/总负债、总借入/总借出、四层账户、`BankBadge` 与 `MoneyText`。居中净资产使用 `size="hero"` | 点整行只提示账户详情在 Phase 4B。没有每行校准按钮 |

账务 Tab 列出 06–18，并写明将在 Phase 4B 接入。会计 Excel 与生物识别写明 Phase 4C。

## 实测

- 环境：Windows，Node v24.13.0，pnpm 10.33.2，Vitest 5.1.2。未跑真机，未跑 `expo prebuild`，未改 `apps/mobile/android/`，未发真实外网，未跑 `pnpm audit`。
- `apps/mobile` 的 `tsc --noEmit` 在修掉 `StyleSheet.absoluteFillObject`（SDK 58 类型只提供 `absoluteFill`）之后退出码 0。
- `pnpm test` 2026-12-24 退出码 0。`packages/core` 24 files / 85 tests。`apps/mobile` 11 files / 46 tests。合计 35 files / 131 tests，0 skip。Phase 4A 首交曾为 129 tests（mobile 11/44）。
- `apps/mobile/tests/phase4aCore5Contract.test.ts` 9 个用例，无 skip。原 7 个保留：令牌十六进制与 44pt、切换必须确认且草稿隔离、隐私 `****` 后还原 `formatMinor`、月历三态与 12px、税额不平不入账、匹配入账后净资产 19887、无 Key 启动并手动入账。网关 `onDelta` 用例同时断言草稿卡入账后 `confirmCount` 从 1 降到 0，同一 `cardId` 再确认被拒绝且分录仍为 1。手指拖动后 `dismissKeyboard()` 为真，`clearDismissKeyboard()` 后为假。新增：2026-08 为 42 格且含 `2026-08-31`，2026-12 仍为 35 格；同一毫秒 3 个 `ent` 号互异，并用同一生成器在 SQLite 上完成公司垫付双边入账。
- `createIdGenerator` 在 `apps/mobile/src/composition/idGenerator.ts`。Node 测试只 import 它和 `createAppController`，不 import `appGraph.ts`。
- 故意违规：写入 `apps/mobile/src/ui/tmpStyleBan.tsx`（`#FFFFFF` 与 `fontWeight: "600"`）后，在 `packages/core` 运行 `pnpm exec vitest run tests/architecture.test.ts`，退出码 1，报「UI 令牌违规」。删除该文件后同一命令退出码 0。文件没有留在树里。
- `pnpm install --frozen-lockfile` 2026-12-24 退出码 0。审查修复补上文档之后再跑 `.\scripts\check.ps1`，退出码 0（35 test files，131 tests，0 skip）。首交那次为 35 test files，129 tests，0 skip。

## 不做

- 06–18 的页面实现
- 会计 Excel、ZIP 导出、生物识别锁、静态字体文件
- `expo prebuild` 与 `apps/mobile/android/`
- 在本地 `check.ps1` 与远端 `check` 变绿之前合并。本审查修复按书面指令合入，功能分支保留
