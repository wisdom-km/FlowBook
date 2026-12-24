# Phase 4B-2 执行计划：工具屏与冷启动

## 口径

Phase 4B-1 已合入 main `ebbf6153833087ac8ac26ba94fb831ac2d88b6cd`。本切片从该提交切出 `feat/phase-4b2-utility-onboarding-6-screens`，只做 11、14、15、16、17、18，以及这些屏用到的装配层和一条契约测试。至此 18/18 屏都有原生实现。

不新增 npm 依赖。不做会计 Excel 与发票 ZIP。不安装 `expo-local-authentication`、`expo-sharing`、`expo-document-picker`、`expo-font`。不跑 `expo prebuild`，不改 `apps/mobile/android/`。PR 打开后停下，等待独立双轴审查，不自行合并。

HTML 只作结构参考。运行时没有 WebView，没有 CDN。金额在装配层用整数字符串解析，不使用 `parseFloat`。

## 装配

`appController.ts` 仍是薄门面。新能力拆到同目录，再展开进控制器。单文件不超过 400 行。

| 模块 | 职责 |
| --- | --- |
| `onboardingOps.ts` | 0 账本时由 `owner` 创建个人账本和可选公司账本，先把新工作区写入授权列表再落库，并切到个人账本。会计创建或读取个人账本会被拒绝。每个新账本按「校准调整、日常支出、日常收入」补齐不计入净资产的内部户。`createAccountFromPicker` 接受预设或自定义名称、空或 4 位尾号、币种、4 层分组和整数期初余额 |
| `toolOps.ts` | `planPdfPages` 转发 `planPdfPageSelection`。批量确认先校验再逐笔走既有入账，已确认的卡不能再记。转交只移动一张待确认卡，不切换当前账本。日历按控制器时钟聚合本月或未来 3 个月，并调用 `exportCalendar`。账单预览不落快照；提交前先复制 `.db`，快照失败则不入库 |
| `settingsOps.ts` | 双模型配置只向界面返回掩码状态。非空保存后重建内存网关。`preferences.json` 记住 `fontPreference` 与 `privacyHidden`。导出、按魔数恢复 `.flowbook`，公司账本导入 `.flowclaim`。恢复后重读工作区并刷新授权。日志导出走 `exportMergedLogs` |
| `utilityBind.ts` / `wireUtility.ts` | 把上面的函数收成控制器方法。备份字节和报销包字节留在内存，供界面钩子使用，不接系统文件选择器 |

没有新的日志事件名。`calendar_export_done` 仍只有 `channel` 与 `item_count`。偏好保存的 `settings_saved` 只有 `font_preference` 与 `privacy_hidden`。双模型保存仍只有 `chat_configured` 与 `vision_configured`。明文 `apiKey` 不进日志，也不出现在非输入态快照里。

## 6 屏对照

| 稿 | 屏 | 对照到的结构 | 实测行为 | 未核实 |
| --- | --- | --- | --- | --- |
| 11 | `AiBatchConfirmSheet.tsx` | 多笔草稿、勾选/全选、支付账户、批量确认、暖橙防串账条、PDF 选页 | 待确认数大于 0 时从 01 进入。转交文案写明不切账本。超过 5 页必须勾选，最多 5 页，并注明原 PDF 仍归档 | 像素 |
| 14 | `BankAccountPickerScreen.tsx` | 搜索、地区胶囊、`BankBadge`、自定义名称/尾号/币种/分组/期初/净资产开关 | 从 05「添加账户」进入。保存后回到资产页。非法尾号不入库 | 像素 |
| 15 | `CalendarExportSheet.tsx` | 24px 顶圆角抽屉、本月/未来 3 个月、Gemini 提示词与 `.ics` | 从 04 和 08 进入。预览可选中复制，含「不要修改」提示和条数。04/08 不再写 Phase 4B 占位 | 系统分享留 Phase 4C |
| 16 | `BillImportPreviewScreen.tsx` | 粘贴 CSV、三项统计、逐行徽章、资金账户、快照后确认 | 从 08 和 17 进入。预览不写快照。确认后刷新。外部字节钩子留给 Phase 4C，文案不把缺字节说成 Phase 4C | 系统文件选择器 |
| 17 | `SettingsDiagnosticsScreen.tsx` | 双模型、隐私与字体、备份与报销包、诊断日志 | 从 01 和 05 进入。已配置显示绿标。字体写入 `preferences.json`。生物识别和系统分享标明 Phase 4C。公司态才显示 `.flowclaim` | 真机生物识别与分享 |
| 18 | `OnboardingColdStartScreen.tsx` | 三步可跳过、常用预设多选、可选 Key、换机恢复 | 0 账本时 `FlowShell` 直接呈现，并藏起底栏。17 可再打开以添加公司账本。恢复入口在没有字节时说明还没有可读备份 | 真机首次安装 |

09 仍保留「一键打包给会计将在 Phase 4C 接入。这不是报错。」04 和 08 里的 Phase 4B 占位已去掉。

## 实测

- 环境：Windows，Node v24.13.0，pnpm 10.33.2，Vitest 5.1.2。未跑真机，未跑 `expo prebuild`，未改 `apps/mobile/android/`，未发真实模型请求，未跑 `pnpm audit`。
- `apps/mobile/tests/phase4b2Screens6Contract.test.ts` 先单独跑通：6 个用例，0 skip，351 行。覆盖 0 账本冷启动后立即记账和校准、会计看不到个人账本、银行搜索与非法尾号、批量确认与不静默切账本、PDF 8 页选页、日历双通道、微信 CSV 的快照/转账/重复单号、双模型密钥、字体偏好、`.flowbook` 魔数恢复和脱敏日志。
- 全量 `.\scripts\check.ps1` 2026-12-24 退出码 0（37 test files，143 tests，0 skip；core 24/85，mobile 13/58）。密钥扫描通过。
- 像素对照、真机点击、M-10 和 `pnpm audit` 未核实。本 PR 尚未经过独立双轴审查，M-07 未过审。
