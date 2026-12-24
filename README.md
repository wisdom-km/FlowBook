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

- **阶段**：Phase 0 已合入 `main`（`e9d0d7ea6080d16f7c8d8e67d17b2b6dc1252cfb`，PR #1）。Phase 1A 复式核心与四处会计边界修复在 `feat/phase-1a-core-ledger`。PR #2 的合入状态以 GitHub 上该 PR 的 `mergedAt` 为准。
- **视觉合同**：`D:\flowbook-ui-stitch\` 全套 18 屏 Stitch 原型图与 [`DESIGN.md`](file:///D:/flowbook-ui-stitch/DESIGN.md) 已确认。
- **字体方案**：默认「系统原生中文字体 + 开源 `Inter` 金融数字」，支持切换开源 `思源黑体 Noto Sans SC`（全部 SIL OFL 1.1，严禁打包苹果字体）。
- **业务代码**：`packages/core` 有整数金额、复式入账、税额校核、公私联动、借贷、退款、校准、4 层资产计算、银行卡预设和微信/支付宝账单解析。SQLite、XLSX 提取、`.flowbook`/`.flowclaim`、旁路 JSON 和滚动日志在 `apps/mobile/src/adapters`。没有 AI 网络请求或 18 屏界面。

## 开源协议与仓库

- 许可证：[MIT License](LICENSE)（仓库计划开源发布于 GitHub：`wisdom-km/FlowBook`）。
- 公开仓库**严禁**提交任何 `.env`、API Key、`local.properties`、`*.db`、`*.apk`、`*.flowbook` 或非开源品牌字体包。

## 开发环境（Windows）

- Node.js + `pnpm` workspace
- Android Studio（复用 JDK `D:\Andiord\jbr` 与 Android SDK `D:\DevAndroidSdk`，写入本地 `apps/mobile/android/local.properties`，不入 Git）
- Android 包名：`io.github.wisdomkm.flowbook`

### 在 Android Studio 中打开

Phase 4C 已重新生成 `apps/mobile/android`（`CI=1 npx expo prebuild --platform android`）。
1. 打开 Android Studio → **Open** → 选择 **`D:\FlowBook\apps\mobile\android`**；
2. 确认 Gradle JDK 指向 `D:\Andiord\jbr`，本地 `local.properties` 包含 `sdk.dir=D\:\\DevAndroidSdk`（该文件已在 `.gitignore` 中忽略）；
3. 命令行编译 Debug APK：在该目录设置 `JAVA_HOME=D:\Andiord\jbr` 后执行 `.\gradlew.bat assembleDebug`。产物是 `app/build/outputs/apk/debug/app-debug.apk`。本地留存的安装包统一复制到 `D:\FlowBook\apk\FlowBook-debug.apk`（只留在本机，不入 Git）。根 `.gitignore` 同时忽略 `*.apk` 与 `/apk/`。`local.properties`、`cxx-staging/` 也不进 Git。pnpm 的路径会超过 260 字符，SDK 自带 Ninja 1.10.2 编不过。本机已把 `D:\DevAndroidSdk\cmake\3.22.1\bin\ninja.exe` 换成官方 1.13.1，旧文件留在同目录 `ninja-1.10.2.exe`；
4. 后续编码分工：**Grok CLI** 在 `D:\FlowBook` 终端写 TypeScript / Expo 代码与单测，**Android Studio** 负责原生 Gradle 工程编译、模拟器/真机调试与装机。

## 常用命令

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
.\scripts\check.ps1
```

Android Studio 打开 `apps/mobile/android` 前，确认本机 `apps/mobile/android/local.properties` 含 `sdk.dir=D\:\\DevAndroidSdk`（该文件不进 Git），Gradle JDK 指向 `D:\Andiord\jbr`。

## Phase 0 依赖

| 包 | 用途 | 许可证 | 说明 |
| --- | --- | --- | --- |
| `expo` ~58.1.5 | Android 壳与 prebuild | MIT | ADR 0002 已选定。不另引第二套 UI 运行时 |
| `react` 19.3.0 / `react-native` 0.88.2 | Expo SDK 58 绑定的界面运行时 | MIT | 版本跟 SDK，不单独升级 |
| `typescript` 5.9.3 | `strict` 类型检查 | Apache-2.0 | 停在 5.9，不跳到与 SDK 58 未对齐的 TypeScript 7 |
| `vitest` 5.1.2 | core 单测与 `architecture.test.ts` | MIT | 只测纯 TypeScript，不引入 Jest |
| `@types/react` 19.3.4 | `App.tsx` 类型 | MIT | 仅开发依赖 |

## 文档入口

- 给 AI / 开发者开工指针：[`AGENTS.md`](AGENTS.md)
- 产品需求与验收标准：[`PRD.md`](PRD.md)
- 分层架构、表结构、AI Harness 与日志：[`ARCHITECTURE.md`](ARCHITECTURE.md)
- 协作规则、依赖白名单与完成标准：[`RULES.md`](RULES.md)
- 架构决定记录：[`docs/adr/`](docs/adr/)
- 起手与产品防漏清单：[`docs/new-project-checklist.md`](docs/new-project-checklist.md)
- Phase 0 执行计划：[`docs/exec-plans/phase-0-scaffold-and-guardrails.md`](docs/exec-plans/phase-0-scaffold-and-guardrails.md)
- Phase 1A 执行计划：[`docs/exec-plans/phase-1a-core-ledger.md`](docs/exec-plans/phase-1a-core-ledger.md)
- Phase 4C 执行计划：[`docs/exec-plans/phase-4c-native-export-biometrics-and-apk.md`](docs/exec-plans/phase-4c-native-export-biometrics-and-apk.md)
