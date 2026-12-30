# 个人端 AI 助手升级执行记录

基线 `ff9fda4a4acf9f6e98b28d1014c654106bb843d3`，数据库 v4。基线 Release APK 的 SHA-256 为 `bcca944dd8b070ccad5ffe3813af2d821e59f647abecbf093a50e4f178d6c936`。

## 阶段 0

公开语料位于 `apps/mobile/tests/assistantRoadmapBaseline.test.ts`。独立审查会话保管 30 条盲测。试验使用合成 SQLite 及本地网关替身。产品基线对后续阶段预期不匹配的用例保留在证据中。任何未经确认的流水写入或超出预期的提醒写入均使测试失败。

Windows PowerShell 复跑：

```powershell
$env:FLOWBOOK_ASSISTANT_BASELINE_DIR = Join-Path (Get-Location) 'apk/assistant-roadmap/stage-0'
pnpm --dir apps/mobile exec vitest run tests/assistantRoadmapBaseline.test.ts
.\scripts\check.ps1
```

`cases.json` 逐例记录预期动作、参数、允许写入数、实际动作、耗时、调用次数和流水写入数。耗时包含本地控制器及替身执行，真实供应商延迟与费用待授权验证。

## 阶段 1 进度

已完成工具参数校验和执行核心的单元验证。两种完整响应进入同一工具目录，丢弃断流和多动作提案。执行核心核对账本、会话和代次，复用已生成的回执。模拟记账只返回金额预览。

新增 `assistantRoadmapRegression.test.ts` 对已支持的提醒实行硬断言，包括原句、去重和两侧账本。原 ID 的改期验证当前手动入口，聊天改期和旧通知撤销需随阶段 2 验证。跨币种金额继续由 `deviceFeedbackFx.test.ts` 核对。信用消费待 5A 接入实际账户和草稿。

待验证真实供应商能力并接入移动网关、聊天卡片和历史记录回查。此检查点为纯核心与测试变更，继续使用阶段 0 的产品 APK。

原始信封和原生参数经过同一套词法校验。校验按解码后的字段名拒绝重复键，保留金额原始写法直到确认它是安全范围内的正整数。移动网关接入时须保留原生参数字符串。当前回执缓存只覆盖单个执行实例的查询与预览。接入真实写入前须验证重建和并发情况下的持久幂等。

阶段 1 的本机产品试验接入个人对话。支持按全名查账户和金额演练卡。卡片确认、取消受账本和对话代次约束。产品检查覆盖公司、重复操作、切账和流水。在线两种通道的真实供应商验收另待获准配置。

阶段 1 合成网关提供分片原生工具提案和分片结构化 JSON，两条协议共用控制器的账户引用、作用域检查、结果和模拟卡。隐私模式、重复分片、断流、伪造引用和迟到响应均有回归覆盖。
