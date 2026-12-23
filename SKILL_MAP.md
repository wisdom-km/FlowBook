# Skill Map — FlowBook

记录本项目实际使用过的 Agent Skills、状态、证据与下一步（严格区分「已用过」与「待用」）。

| Skill | 状态 | 证据 | 下一步 |
| --- | --- | --- | --- |
| `architecture-from-idea` | 已用 | 完成 6 轮需求对齐、档位锁定（长期 + 曳光弹节奏、`[D]` 是、`[P]` 是）、产品闭环 5 问与 `docs/adr/0001`–`0005` | 进入编码前保持 ADR 同步 |
| `grilling` | 已用 | 完成 Q1–Q17 与 G1–G7 决策树访谈并逐项拍板 | 立项阶段已收口 |
| `apple-design-coach` | 已用 | 指导 `05` 屏重设计与全站 18 屏统一开源线性图标、圆角矩形一致性（见 `D:\flowbook-ui-stitch\DESIGN.md`） | Phase 4 UI 审查时对照复查 |
| `stitch-ui` | 已用（设计稿导出阶段） | 通过 Stitch MCP 创建 `FlowBook UI v1` 项目并拉回 18 屏 `code.html` + `preview.png` 到 `D:\flowbook-ui-stitch\` | Phase 4 按原生翻译分支落地到 RN |
| `agent-constraint-docs` | 已用 | 生成 `AGENTS.md`、`CLAUDE.md`、`.cursor/rules/`、`PRD.md`、`ARCHITECTURE.md`、`RULES.md`、`docs/` 模板 | 后续改动规格同 PR 同步文档 |
| `project-essentials` | 进行中（G0） | 建立 `.gitignore`、`.env.example`、`docs/WAIVERS.md`、G0 门禁表（部分项待 Phase 0 补齐） | Phase 0 补齐锁文件、测试与检查脚本 |
| `architecture-guardrails` | 待用（Phase 0） | 规则已登记进 `ARCHITECTURE.md` 第 7 节 | Phase 0 由 Grok CLI 落地 `architecture.test.ts`、`scripts/check.ps1`、`ci.yml` 并故意违规验证 |
| `llm-chat-harness` | 待用（Phase 3） | 三层路由、SSOT、思考档、截断防护与排版规则已写入 `ARCHITECTURE.md` 第 10 节 | Phase 3 落地 AI 网关与模拟容错测试 |
| `vibe-coding-loop` | 待用（Phase 0–4） | 已建立 Phase 0 执行计划 | 每个切片执行 G1/G2 闭环 |
| `code-review` | 待用（Phase 0–4） | 已在协作流程中约定「Grok CLI 写码 → 审查闭环」 | 每次 Grok 交付后执行独立审查 |
| `debug-with-logs` | 待用（按需） | 日志规范与事件表已写入 `ARCHITECTURE.md` 第 11 节 | 遇到未知故障时按 `request_id` 排查 |
