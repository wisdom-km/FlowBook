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

- **版本**：v1.0.0 已正式发布（Android 首发，GitHub Release 附安装包与 SHA-256 校验）。
- **产品**：全套 19 屏 Stitch v2、10 套渐变主题、AI 思考链与多模态识票、个人/公司双账本与 4 层资产、`.flowbook` 备份恢复。
- **视觉合同**：`D:\flowbook-ui-stitch\v2\`。2026-12-26 用户书面确认已在真机安装并通过：发送后 AI 气泡完整展示不遮挡、短思考区无空白、支付宝风滚轮日期选择器与本季纯展示栏正常、苹果风设置页正常。与设计稿的逐像素对照仍未核实。
- **字体方案**：默认「系统原生中文字体 + 开源 `Inter` 金融数字」，支持切换开源 `思源黑体 Noto Sans SC`（全部 SIL OFL 1.1，严禁打包苹果字体）。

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

新开一个终端，进入 `D:\FlowBook` 后：

```powershell
pnpm install --frozen-lockfile
.\scripts\check.ps1
```

`.\scripts\check.ps1` 依次做类型检查、测试、密钥扫描和 `node scripts/check-release.mjs`。

离线 Release APK（不进 Git）。在 `D:\FlowBook\apps\mobile\android` 执行：

```powershell
$env:JAVA_HOME = "D:\Andiord\jbr"
.\gradlew.bat assembleRelease
Copy-Item app\build\outputs\apk\release\app-release.apk D:\FlowBook\apk\流记-v1.0.0-release.apk -Force
Copy-Item app\build\outputs\apk\release\app-release.apk D:\FlowBook\apk\流记-release.apk -Force
```

未设置 `FLOWBOOK_RELEASE_STORE_FILE` 时，Release 仍用调试签名，方便本机覆盖安装。设置了该环境变量才改用外部 keystore。密码不要写进仓库。

## 版本回滚步骤

1. 先在流记设置里导出 `.flowbook` 备份，确认文件还在。没有这份备份时，不要覆盖安装更旧的包。
2. 代码退回上一版标签：`git checkout <上一个版本标签>`。当前发布标签是 `v1.0.0`。这一版之前没有更早的发布标签。要安装更旧的包时，仍须先导出 `.flowbook` 备份。
3. 安装上一版 APK。Android 不能直接把 versionCode 2 降到 1。先卸载，或先保留上面的备份再安装旧包，然后用备份恢复。
4. 数据库结构从第 2 版退回第 1 版时，只删除 `journal_lines_entry_direction` 索引和两条 `audit_logs` 触发器，不删除账本行。开发侧调用 `rollbackMigration(db, 1)`。第 1 版没有 `down`，不能退回 0。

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
