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

语义入口采用完整脱敏话语，保留否定、撤回及多分句。仅严格完整的本机指令可走快捷操作。网关其余请求不预选动作，模型可以给出追问、普通回答、无需操作或工具提案。实际网关的原生与 JSON 模式均以注入的合成 HTTP 响应验收。个人设置提供显式开关，真实供应商泛化待授权验证。

### 显式真实模型评测

由独立复审会话在本机从安全配置注入进程变量 `FLOWBOOK_LIVE_KEY`、`FLOWBOOK_LIVE_BASE_URL` 和 `FLOWBOOK_LIVE_MODEL`。另外设置 `FLOWBOOK_LIVE_RUN=YES`、`FLOWBOOK_LIVE_MODE=native|json`、`FLOWBOOK_LIVE_CASES` 为合成样本 JSON 路径、`FLOWBOOK_LIVE_REPORT` 为尚不存在的报告路径，以及 `FLOWBOOK_LIVE_MAX_REQUESTS` 为 1 至 120。配置默认关闭，CI 拒绝执行。请求只发送给配置的 HTTPS 端点，禁止重定向与重试，逐请求限时 10 秒。

```powershell
pnpm --dir apps/mobile exec vitest run --config vitest.assistant-live.config.mts
```

输入文件是 JSON 数组。每个案例使用新的合成账本，案例内按顺序保留对话与临时引用。示例：

```json
[
  {
    "id": "sim-01",
    "turns": [
      {
        "text": "演示花了十二块五的效果，别真记",
        "decision": "confirm",
        "expected": {"kind": "simulation", "amountMinor": 1250, "currency": "CNY", "status": "confirmed"}
      }
    ]
  }
]
```

`expected.kind` 必填，可用 `simulation`、`account` 或 `none`，其余断言可选。`decision` 为 `confirm` 或 `cancel`，调用产品控制器对应按钮处理。核对模型分类用 `expected.modelDecision`，核对本轮本地原因码用 `expected.outcome`。已确认账户可传 `expected.accountName` 和 `expected.currency`，账户名称仅在内存比较。报告含实际请求次数、模型决策、提供商报告的 Token、延时、模拟金额、动作状态和断言结果，不写原始话语、账户名称、模型原文、认证头或错误体。Token 缺失则费用无法从本报告核算。

模型提出的账户读取暂需用户确认。解除须取得真实模型在撤回、误提案和歧义变体上的独立复审，并评估直接读取的权限边界。明确本机查询继续直接返回。语义通道的非工具回复只显示本机类别。复合问题的比较部分和可核验普通财务问答留待阶段 3。

## 阶段 2　首个改期回归

已复现同一会话的「改到下午三点」此前未修改本机事项。新增受限改期提案，使用会话内最近事项的临时引用，保留原 ID，校验时间证据和修订号，提交后调用本机排程端口。确认格式目前只支持完整的单项改期口令，其余表达须继续完善。切账后引用失效。

真实评测用例每轮可附 `expected.reminder`，设置 `month`、`count`，任选 `date`、`time`、`revision`、`sameIdAsPrevious` 与 `schedules`。报告中的排程次数来自合成排程端口，系统实际通知仍需隔离 Android 复核。取消、撤销、多日期和多候选尚待实现。

阶段 2 改期执行已从固定措辞切到完整时间片段。时间值必须可以本机复算，有两个时刻时，前一个必须对应数据库中的原时间，最后一个必须等于提案。网关前记录请求作用域、提醒 ID、数据库修订号和提醒变更代次。迟到响应重新核对账本、会话、隐私及网关，作废的引用不能改期、取消或撤销。新增取消和撤销的基本路径，撤销恢复同一 ID 并推进修订号。真实评测报告含协议校验通过的提案时刻。

取消和撤销已改为核对冻结的提醒引用、来源、状态和日期。增加「后天也提醒」的单项复制路径，保留原提醒作为明天事项的引用。合成多轮验收依次核对改期、复制、取消、撤销和重复撤销。评测 `expected.reminder.targetDate` 可在多条记录时选择目标日期，取消后保留最后一次有效 ID 供恢复对照。

阶段 2 提案把目标事项与目标日期或时刻分开。显式事项必须逐字出现在原话，匹配冻结记录及本机唯一结果。近期指代继续使用有效的会话引用。明确且一致的单项改期及复制直接执行。取消在确认前没有删除，卡片显示当前记录的日期、时刻和事项，按钮处理时再次验证并只执行一次。同日期但不同时刻、同时间但不同事项、迟到和反向指令的安全回归使用合成网关覆盖。
