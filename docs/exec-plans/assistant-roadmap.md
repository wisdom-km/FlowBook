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
