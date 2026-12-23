# ADR 0003：AI Harness 三层路由、双模型 BYOK 与多模态 PDF 策略

## 背景

FlowBook 以 AI 为底座赋能全软件，但财务软件绝不能容忍大模型心算出错、静默写账、半截 JSON 误执行或客户端硬编码 API Key。同时现实中公司发票大量以 PDF 形式经微信分享进来，而部分 OpenAI 兼容视觉模型仅接受图片输入。

## 选项

1. 把全库账单塞进 user prompt 让大模型直接算账并返回动作执行。
2. 按 `llm-chat-harness` 与 `loaf-ledger` 实战经验：L0 本地快通道（0ms）/ L1 `LedgerDigest` 预计算 + XML 分节 / L2 多模态双 Schema 提取 + 数学反算；对话与识图双模型解耦配置，V1 BYOK 存 `expo-secure-store`，V2 切换后端代理网关。

## 决定

选 2。所有 AI 写入必须先进入确认卡；流式先读 `finish_reason`；思考烧空正文仅当次单问关思考重试；半截 JSON 只展正文绝不执行写动作。PDF 附件原件 100% 留档，送识图前本地转 JPEG；超过 5 页时弹页码选择器（≤ 5 页分批识图）。语音输入直接复用手机系统输入法，不内置麦克风录制/ASR。

## 后果

大幅降低幻觉、超时、成本与法务/权限复杂度；需要为 `AiGatewayPort`、`PdfPagePort` 编写清晰契约与模拟容错测试。

## 状态

采纳（2026-12-23）。
