# FlowBook 起手与产品防漏清单（继承自 `loaf-ledger` 实战）

## 一、产品闭环 5 问（强制前置）

1. **哪些判断是自动 / AI 推断？手动兜底与恢复自动在哪一屏？**
   - 自动：多模态识票/拆单、账本归属建议、分类匹配、税额拆分、导入去重。
   - 兜底：入账前必经原图对照/批量确认卡（可全字段改）；已入账在 `07` 账单详情页可改分类/账本/账户/标签并点「恢复 AI 建议」或红字冲销；断网/未配 Key 时 `10` 手动记一笔全功能可用。
2. **分类、余额、订阅月均、毛利、应收应付的单一事实源在哪？**
   - 全部在 `packages/core`（`LedgerCalculator` / `LedgerDigest` / `CurrencyConverter`），UI、筛选、日历导出与 AI 摘要调用同一份纯函数。
3. **草稿、筛选、未保存表单状态生存期是否独立于切页？**
   - 是。AI 未发送草稿（按 `workspace_id` 隔离）、当前筛选与未提交表单全部提升至 `apps/mobile/src/state/`（Zustand），切 Tab/二级页/账本后再切回仍保留。
4. **是否按 1000+ 条、1 年真实规模设计？**
   - 是。流水列表虚拟化分页、AI 卡片超 4 张默认折叠、聊天历史上限 30 会话 × 60 轮、日志留 2 天且单日 512 KB 截尾留 256 KB。
5. **高频状态表达与物理热区底线？**
   - 三层语义（浅底 + 同色 Bold 700 + 圆点/图标），数字全站 `tabular-nums` 精确到分，可点热区 ≥ 44×44，中文强调禁用 SemiBold 600。

## 二、逐项核对表

| 条目 | 状态 | FlowBook 方案与落点 |
| --- | --- | --- |
| 自动推断旁必有手动兜底 | 已定 | `03` / `11` 确认卡 + `07` 恢复 AI 建议 + `10` 手动记账 |
| 业务口径只有一份 | 已定 | `packages/core/src/application/digest/` |
| 草稿跨页且按账本隔离 | 已定 | `apps/mobile/src/state/`（键控 `workspace_id`） |
| 破坏性动作先确认 + 可回退 | 已定 | 切账本二次确认（`02`）；红字冲销；导入/恢复前 `before-restore-*.db` |
| 失败有带编号的人话提示 | 已定 | `Result` 错误映射 + `request_id` 可复制 |
| 备份看文件头魔数、瘦身打包 | 已定 | `.flowbook`/`.flowclaim`（`PK\x03\x04`/`PK\x05\x06`），只打被引用附件，图片 >512KB 包内重压，PDF 原件保留，互斥锁与路径重写 |
| 日志留 2 天、512KB 截尾、零泄密 | 已定 | `LogSanitizer` + `ARCHITECTURE.md` 第 11 节 |
| 键盘与安全区防双重消费 | 已定 | 外层消费安全区 + 内层独立 `imePadding()` + `isDragging` 分离程序滚底 |
| AI 静态 system + 动态 XML user | 已定 | `ARCHITECTURE.md` 第 10 节 |
| 流式先捕 `finish_reason`、半截 JSON 不执行写动作 | 已定 | `ARCHITECTURE.md` 第 10 节、验收 `AC-15` |
| 字体与图标版权纯净 | 已定 | `Inter` + `Noto Sans SC`（SIL OFL 1.1）+ `lucide-react-native` + 开源银行 SVG |
| PDF 超 5 页交互 | 已定 | 原件 100% 保留 + 选页抽屉（≤ 5 页送识图） |
| 内置兜底汇率 | 已定 | `packages/core` 内置常用币种静态参考汇率 |
