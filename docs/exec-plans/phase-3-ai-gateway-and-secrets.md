# Phase 3 执行计划：AI 网关、密钥隔离、汇率缓存与账本状态

## 口径

本切片只做四件事。界面、`expo prebuild` 和 `apps/mobile/android/` 不动。测试不发真实外网请求。独立审查针对 `183530b4f20e22cd20e28e9b689f06d320c92150`。修复提交在本地 `check.ps1` 与远端 `check` 变绿后，按书面指令合并。

1. 核心端口与编排。`packages/core` 仍是纯 TypeScript。`AiGatewayPort` 把 `streamChat` 和 `extractVision` 分开，方便以后换成 V2 代理。`SecretStorePort` 只提供 get / set / delete。`AiDualModelConfig` 里对话和识图各自有 `baseUrl`、`model`、`apiKey`。`PdfPagePort` 只读页数和渲染单页 JPEG，原 PDF 的相对路径不改。`FxRatePort` 读公开参考汇率，失败时用 `FALLBACK_CNY_PER_UNIT_E6`。
2. `runAssistantTurn`。空 `requestId` 直接拒绝，不写日志。L0 先走已有的 `chatQuickReply`，命中则 `route: "L0"`，不调用网关，也不做摘要。未命中才 `buildLedgerDigest`，静态 system 仍是原来的 `ASSISTANT_SYSTEM`。L2 按 `THINKING_OUTPUT_BUDGET` 把输出上限传给网关：low 4096、medium 6144、high 8192、off 3072。可选 `onDelta` 原样传给两次 `streamChat`。`decideThinkingRetry` 命中时记一次 `ai_request_retry`，只对本问再调一次 `gear: "off"`，不写永久降级。最终正文仍为空时只记一次 `ai_request_empty`，返回带 `request_id` 的 `assistant_empty`，不把失败句写进传入的历史数组。网关对 HTTP 200 只记 `ai_request_done`，不抢记空回复。非空文本交给已有的 `unpackAssistantReply`。`suggestedWorkspaceType` 与当前账本不一致时返回 `crossWorkspaceAlert`，不改工作区类型。
3. `extractReceipts`。1 到 5 张图并行 `extractVision`。超出范围返回 `vision_rejected`，调用次数为 0。解析前剥掉可选的 Markdown 围栏，截断 JSON 仍拒绝。个人草稿要求 `amountMinor > 0`。公司草稿要求 `grossMinor > 0`、`netMinor >= 0`、`taxMinor >= 0`，否则 `non_positive_amount`。`vat_special` 与 `vat_normal` 要求发票号；`bank_slip`、`contract`、`receipt`、`other` 允许发票号和购方为空。PDF 先 `getPageCount`，再交给已有的 `planPdfPageSelection`。超过 5 页且没有 `requestedPages` 时 `needsUserSelection: true`，不渲染、不识图，`relPath` 原样返回。页数失败也记 `pdf_render_failed`（`total_pages=0`，`selected_count=0`）。选定页渲染成功记 `pdf_render_done`，失败记 `pdf_render_failed`。公司税票调用已有的 `verifyInvoiceTotals`。`net + tax !== gross` 时草稿带 `totalsMismatch: true` 和原来的人话，不入账。编排函数不接收 `LedgerStore`。
4. 手机适配器。`sseStream.ts` 跨 chunk 拼行，忽略注释和 `[DONE]`，在空 delta 返回前用 `readFinishReason` 读 `finish_reason`。`onDelta` 按注入时钟 70ms 节流，测试不真等 70ms。`openAiGateway.ts` 实现端口，默认 `globalThis.fetch`，测试注入 `fetchFn`。对话走 SSE，并把请求上的 `onDelta` 交给节流累加器。识图走 JSON。HTTP 200 结束只记 `ai_request_done`。HTTP 400 且当时带了 `reasoning_effort` 时，按 `baseUrl|model` 记在实例内存里并立刻不带该参数重试一次，`max_tokens` 仍用本次请求的预算。断网、超时、HTTP 5xx，以及没带思考参数的 400，都不写入这张表。`expoSecretStore.ts` 只转调 `expo-secure-store`。`aiConfigStore.ts` 通过 `SecretStorePort` 读写双模型配置，`settings_saved` 只记 `chat_configured` 与 `vision_configured`。`fxRateService.ts` 在同币种时直接返回 `rateE6=1000000`、`source=identity`，不发网络。其他币种先查当日 `fx_rates_cache`，未命中才用注入的 `fetchFn` 拉取，URL 可用 `buildUrl` 替换，把整数 `rate_e6` 写成 `source: "public"`。断网、HTTP 错误或非法正文回退内置表，`isFallback: true`，不把兜底行写入缓存，并记 `fx_rate_fallback`。`chatWorkspaceStore.ts` 按 `workspaceId` 保存草稿、待确认卡和月历筛选。程序滚底时 `noteScroll` 不把 `dismissKeyboard` 设为 true。`clearDismissKeyboard()`，以及 `beginProgrammaticScroll()` 和 `beginUserDrag()`，都会把该标记设回 false。

新增原因码：`assistant_empty`、`vision_rejected`、`gateway_failed`。网关失败和空回复的人话都带 `request_id`。

## 新增依赖评估

| 依赖 | 用途 | 许可证 | 体积 | 替代方案 |
| --- | --- | --- | --- | --- |
| `expo-secure-store@58.0.4`（`apps/mobile` 的 `~58.0.4`，由 Expo SDK 58 安装器选定） | `SecretStorePort` 的系统密钥库。对话和识图的 `apiKey` 只放这里 | MIT（`node_modules/.pnpm/expo-secure-store@58.0.4_expo@58.1.5/node_modules/expo-secure-store/package.json`） | 未压缩 245,632 字节 | AsyncStorage 不加密。`react-native-keychain` 不在白名单。不手写 JNI。Node 契约测试不 import 这个模块 |
| `zustand@5.1.1`（`apps/mobile` 的 `^5.1.1`） | 按账本隔离草稿、待确认卡、月历筛选和滚动状态机。状态文件用 `zustand/vanilla` | MIT（`node_modules/.pnpm/zustand@5.1.1_@types+react@19.3.4_react@19.3.0/node_modules/zustand/package.json`） | 未压缩 112,261 字节 | 只靠 React Context 更容易在切换账本时串草稿。Redux 更重。白名单已写明 zustand |

`expo install` 在 `apps/mobile/app.json` 写入了 `expo-secure-store` config plugin。没有跑 `expo prebuild`，没有改 `apps/mobile/android/`。

`pnpm audit` 未跑。

## 实测

- 环境：Windows，Node v24.13.0，pnpm 10.33.2，Vitest 5.1.2。未跑真机，未跑 `expo prebuild`，未发真实外网请求，未跑 `pnpm audit`。滚动状态机只在单测里核对，没有在真机上验证键盘。
- 新增测试：`ac15-assistant-orchestration.test.ts` 8，`ac14-receipt-extraction.test.ts` 7，`aiGatewayContract.test.ts` 7，`fxAndStateContract.test.ts` 6。合计 4 个文件、28 个用例，0 skip。审查修复在这 4 个文件里补了节流透传、空回复只记一次、围栏与正金额、银行回单、页数失败、同币种汇率和键盘复位。
- `packages/core`：24 files / 85 tests。`apps/mobile`：10 files / 37 tests。合计 34 files / 122 tests，0 skip。
- `pnpm install --frozen-lockfile` 与 `.\scripts\check.ps1` 的退出码以本次提交前最后一次实跑为准，写在 `AGENTS.md` 命令表。
- 网关契约把 `zz-apikey`、提问、回复、思维链、金额和图片字节哨兵放进请求或响应。`ai_request_*` 行里没有这些值，也没有 `Bearer` 和主机名。
- 汇率兜底不写入 `fx_rates_cache`。配置日志没有 `apiKey`，也没有 base URL。

## 不做

- `apps/mobile/src/ui` 的 18 屏，含设置页和真机导出
- PDF 原生解码与 JPEG 编码器。`PdfPagePort` 只是端口，测试注入渲染结果
- 生物识别、真实大模型调用、`pnpm audit`
- 在远端 `check` 变绿之前合并。审查修复后的合入只按书面指令执行。
