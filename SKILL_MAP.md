# Skill Map — FlowBook

记录本项目实际使用过的 Agent Skills、状态、证据与下一步（严格区分「已用过」与「待用」）。

| Skill | 状态 | 证据 | 下一步 |
| --- | --- | --- | --- |
| `architecture-from-idea` | 已用 | 完成 6 轮需求对齐、档位锁定（长期 + 曳光弹节奏、`[D]` 是、`[P]` 是）、产品闭环 5 问与 `docs/adr/0001`–`0005` | 进入编码前保持 ADR 同步 |
| `grilling` | 已用 | 完成 Q1–Q17 与 G1–G7 决策树访谈并逐项拍板 | 立项阶段已收口 |
| `apple-design-coach` | 已用 | 指导 `05` 屏重设计与全站 18 屏统一开源线性图标、圆角矩形一致性（见 `D:\flowbook-ui-stitch\DESIGN.md`） | Phase 4 UI 审查时对照复查 |
| `stitch-ui` | 已用（设计稿导出，Phase 4A 只取结构） | 通过 Stitch MCP 创建 `FlowBook UI v1` 项目并拉回 18 屏 `code.html` + `preview.png` 到 `D:\flowbook-ui-stitch\`。Phase 4A 用 StyleSheet 与 `tokens.ts` 翻译 01–05，没有 WebView，没有 CDN | 06–18 留 Phase 4B。未做浏览器像素对照，也不宣称像素还原 |
| `agent-constraint-docs` | 已用 | 生成 `AGENTS.md`、`CLAUDE.md`、`.cursor/rules/`、`PRD.md`、`ARCHITECTURE.md`、`RULES.md`、`docs/` 模板 | 后续改动规格同 PR 同步文档 |
| `project-essentials` | 已用（G0 补齐） | `.gitignore`、`.env.example`、`pnpm-lock.yaml`、`scripts/check.ps1`（2026-12-23 退出码 0） | G3 发布门仍未到，不在 Phase 0 宣称发布 |
| `architecture-guardrails` | 已用 | `packages/core/tests/architecture.test.ts`（含 adapters 不得引用 ui，`state/` 不得引用 ui、adapters、expo、sqlite 或 fetch，且 `ui/` 除 `tokens/` 外禁止十六进制色值和 `fontWeight` 600）；`logSanitizer` 财务与 AI 键名；`apps/mobile/tests/sqliteMigration.test.ts` 拦住空升级和清库；`pnpm test` 2026-12-24 退出码 0（35 test files，129 tests，0 skip；Phase 3 曾为 34 files / 122 tests）。2026-12-24 `apps/mobile/src/ui/tmpStyleBan.tsx` 被色值门禁拒绝，退出码 1，文件已删。2026-12-23 临时 adapters 引用 ui 退出码 1，文件已删；`.github/workflows/ci.yml` job `check`；`main` 保护 PUT 退出码 0（必需检查 `check`，禁止 force push 与删除，管理员不可绕过） | 保护已生效。Phase 4A PR 保持 OPEN。下一步只合入 CI 已绿且经独立审查的 PR，不绕过 `check` |
| `llm-chat-harness` | 已用（Phase 3 编排与网关，Phase 4A 接到 5 屏） | Phase 1B：`packages/core` 已落地 L0 全句确认、`LedgerDigest` 单一口径、短编号、脏历史清洗、静态 system、`finish_reason`、思考烧空单次重试、半截 JSON 不执行写动作、6 块排版与超 4 张折叠。审查修复后金额用 `formatMinor`，半截 `say` 可取未闭合前缀，订阅折算透传 `liveRates`。Phase 3：`runAssistantTurn`、`extractReceipts`、`sseStream.ts`、`openAiGateway.ts`。证据是 `ac15-assistant-orchestration.test.ts`、`ac14-receipt-extraction.test.ts`、`aiGatewayContract.test.ts`。`.\scripts\check.ps1` 2026-12-24 退出码 0（34 test files，122 tests，0 skip）。审查修复后 `onDelta` 透出 70ms 节流片段，HTTP 200 空正文只记 `ai_request_done`，`ai_request_empty` 只由编排记一次。单测注入 `fetchFn`，没有真实外网。Phase 4A 首页把 `onDelta` 交给气泡，70ms 节流仍在网关里 | 真机键盘、70ms 顺滑、其余 13 屏和原生 PDF 渲染仍未做 |
| `vibe-coding-loop` | 已用（Phase 4A，PR 未合并） | Phase 0 已合入 `e9d0d7ea6080d16f7c8d8e67d17b2b6dc1252cfb`。Phase 1A 已合入 `93fa0f6be05da12cdc685dfdcb3da48472772421`。Phase 1B 已合入 `a54f7e803d3bb7ac89459619036cc862b24c9917`。Phase 2A 已合入 `4f34048997ad2bf63a77c752a07b9510ff644a4f`。Phase 2B 在 `feat/phase-2b-import-backup-and-file-logs` 落地微信/支付宝导入、`.flowbook`/`.flowclaim`、旁路 JSON 和 2 天滚动日志。独立审查针对 `9364111c5b9eb5d907728fa7c97caf83f38169ba`。PR #5 在该审查的修复提交经过本地检查与远端 `check` 后按书面指令合并。Phase 3 在 `feat/phase-3-ai-gateway-and-secrets` 落地网关、密钥、汇率缓存和按账本状态。独立审查针对 `183530b4f20e22cd20e28e9b689f06d320c92150`。Phase 3 已合入 main `c3ab2f538f08cb8f3ff5849dcf2e2917176fd2a9`。Phase 4A 在 `feat/phase-4a-design-system-and-core-5-screens`，PR 保持 OPEN，未合并。`pnpm test` 2026-12-24 退出码 0（35 test files，129 tests，0 skip） | Phase 4A 不自行合并。06–18、会计 Excel、生物识别和真机未做 |
| `code-review` | 待用（Phase 0–4） | 已在协作流程中约定「Grok CLI 写码 → 审查闭环」 | 每次 Grok 交付后执行独立审查 |
| `debug-with-logs` | 待用（按需） | 日志规范与事件表已写入 `ARCHITECTURE.md` 第 11 节 | 遇到未知故障时按 `request_id` 排查 |
