# FlowBook

AI 原生离线优先的个人与公司复式记账工作台。Android 首发（Expo / React Native / TypeScript），后续同源延展 iOS 与 V2 PC Web 对账端。

```mermaid
flowchart TD
  user[用户 / 老板]
  app[FlowBook 移动端]
  user --> app
  app --> ai[AI 助手首页]
  app --> ledger[流水与浅底月历]
  app --> hub[账务: 订阅 / 应收应付 / 打包]
  app --> assets[资产: 净资产 / 港美国内卡 / 借贷]
  ai --> core[纯 TS 复式账本核心]
  ledger --> core
  hub --> core
  assets --> core
  core --> db[本机 SQLite + 票据附件]
```

## 当前状态

- **阶段**：立项与设计已完成，准备启动 **Phase 0（Monorepo 骨架 + 自动化架构门禁 + CI）**。
- **视觉合同**：`D:\flowbook-ui-stitch\` 全套 18 屏 Stitch 原型图与 [`DESIGN.md`](file:///D:/flowbook-ui-stitch/DESIGN.md) 已确认。
- **字体方案**：默认「系统原生中文字体 + 开源 `Inter` 金融数字」，支持切换开源 `思源黑体 Noto Sans SC`（全部 SIL OFL 1.1，严禁打包苹果字体）。
- **业务代码**：尚未开工（等待 Grok CLI 按 Phase 0 执行计划施工）。

## 开源协议与仓库

- 许可证：[MIT License](LICENSE)（仓库计划开源发布于 GitHub：`wisdom-km/FlowBook`）。
- 公开仓库**严禁**提交任何 `.env`、API Key、`local.properties`、`*.db`、`*.apk`、`*.flowbook` 或非开源品牌字体包。

## 开发环境（Windows）

- Node.js + `pnpm` workspace
- Android Studio（复用 JDK `D:\Andiord\jbr` 与 Android SDK `D:\DevAndroidSdk`，写入本地 `apps/mobile/android/local.properties`，不入 Git）
- Android 包名：`io.github.wisdomkm.flowbook`

### 在 Android Studio 中打开

Phase 0 完成 `npx expo prebuild --platform android` 后：
1. 打开 Android Studio → **Open** → 选择 **`D:\FlowBook\apps\mobile\android`**；
2. 确认 Gradle JDK 指向 `D:\Andiord\jbr`，本地 `local.properties` 包含 `sdk.dir=D\:\\DevAndroidSdk`（该文件已在 `.gitignore` 中忽略）；
3. 后续编码分工：**Grok CLI** 在 `D:\FlowBook` 终端写 TypeScript / Expo 代码与单测，**Android Studio** 负责原生 Gradle 工程编译、模拟器/真机调试与装机。

## 常用命令（Phase 0 搭建后启用）

```powershell
pnpm install --frozen-lockfile
.\scripts\check.ps1
```

## 文档入口

- 给 AI / 开发者开工指针：[`AGENTS.md`](AGENTS.md)
- 产品需求与验收标准：[`PRD.md`](PRD.md)
- 分层架构、表结构、AI Harness 与日志：[`ARCHITECTURE.md`](ARCHITECTURE.md)
- 协作规则、依赖白名单与完成标准：[`RULES.md`](RULES.md)
- 架构决定记录：[`docs/adr/`](docs/adr/)
- 起手与产品防漏清单：[`docs/new-project-checklist.md`](docs/new-project-checklist.md)
- Phase 0 执行计划：[`docs/exec-plans/phase-0-scaffold-and-guardrails.md`](docs/exec-plans/phase-0-scaffold-and-guardrails.md)
