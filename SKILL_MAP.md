# Skill Map — FlowBook

记录本项目实际使用过的 Agent Skills、状态、证据与下一步（严格区分「已用过」与「待用」）。

| Skill | 状态 | 证据 | 下一步 |
| --- | --- | --- | --- |
| `architecture-from-idea` | 已用 | 完成 6 轮需求对齐、档位锁定（长期 + 曳光弹节奏、`[D]` 是、`[P]` 是）、产品闭环 5 问与 `docs/adr/0001`–`0005` | 进入编码前保持 ADR 同步 |
| `grilling` | 已用 | 完成 Q1–Q17 与 G1–G7 决策树访谈并逐项拍板 | 立项阶段已收口 |
| `apple-design-coach` | 已用 | 指导 `05` 屏重设计与全站 18 屏统一开源线性图标、圆角矩形一致性（见 `D:\flowbook-ui-stitch\DESIGN.md`） | Phase 4 UI 审查时对照复查 |
| `stitch-ui` | 已用（设计稿导出阶段） | 通过 Stitch MCP 创建 `FlowBook UI v1` 项目并拉回 18 屏 `code.html` + `preview.png` 到 `D:\flowbook-ui-stitch\` | Phase 4 按原生翻译分支落地到 RN |
| `agent-constraint-docs` | 已用 | 生成 `AGENTS.md`、`CLAUDE.md`、`.cursor/rules/`、`PRD.md`、`ARCHITECTURE.md`、`RULES.md`、`docs/` 模板 | 后续改动规格同 PR 同步文档 |
| `project-essentials` | 已用（G0 补齐） | `.gitignore`、`.env.example`、`pnpm-lock.yaml`、`scripts/check.ps1`（2026-12-23 退出码 0） | G3 发布门仍未到，不在 Phase 0 宣称发布 |
| `architecture-guardrails` | 已用 | `packages/core/tests/architecture.test.ts`（含 adapters 不得引用 ui）；`logSanitizer` 财务与 AI 键名；`.\scripts\check.ps1` 的退出码见 `AGENTS.md` 命令表；同日临时 `packages/core/src/utils/tmp.ts` 被拒，退出码 1，文件已删；`.github/workflows/ci.yml` job 名 `check` | 用 `gh api` 开启 `main` 分支保护，把 `check` 设为必需状态检查。C-03 在该命令成功前保持未落地 |
| `llm-chat-harness` | 待用（Phase 3） | 三层路由、SSOT、思考档、截断防护与排版规则已写入 `ARCHITECTURE.md` 第 10 节 | Phase 3 落地 AI 网关与模拟容错测试 |
| `vibe-coding-loop` | 已用（Phase 0 收口） | 错误边界、日志隐私键和 adapters→ui 门禁写在 `feat/phase-0-scaffold`。合入要等本提交的 CI `check` 变绿，并且 `main` 保护真实生效。未合并 | 保护生效且 CI 绿后再合入 PR #1；Phase 1 仍按一个切片一轮循环 |
| `code-review` | 待用（Phase 0–4） | 已在协作流程中约定「Grok CLI 写码 → 审查闭环」 | 每次 Grok 交付后执行独立审查 |
| `debug-with-logs` | 待用（按需） | 日志规范与事件表已写入 `ARCHITECTURE.md` 第 11 节 | 遇到未知故障时按 `request_id` 排查 |
