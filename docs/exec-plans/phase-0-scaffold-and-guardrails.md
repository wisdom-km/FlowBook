# 执行计划：Phase 0 — Monorepo 骨架、架构护栏与最小冒烟

> **状态**：已在 `feat/phase-0-scaffold` 执行，并补上错误边界、日志隐私键和 adapters→ui 门禁（2026-12-23）。合入状态以 PR #1 为准。
> **关联关口**：补齐 G0（M-02 / M-04 / M-06 / M-08 / M-09）并为 Phase 1 打好地基

## Goal（做成什么）

在 `D:\FlowBook` 建立干净可运行的 `pnpm` Monorepo（`packages/core` + `apps/mobile` 最小壳 + 预留 `apps/web`）、自动化架构门禁（`architecture.test.ts`）、一条命令全量检查脚本（`scripts/check.ps1`）、PR CI 工作流（`.github/workflows/ci.yml`），以及两个最小核心模块冒烟（整数 `Money` 运算与 `LogSanitizer` 脱敏），并做一次**故意违规被拒**的真实演练验证。

## Context（相关文件）

- 必读：`AGENTS.md`、`RULES.md`、`ARCHITECTURE.md`（第 3 / 6 / 7 / 9.1 / 11 / 12 节）、`docs/adr/0002-expo-rn-monorepo-and-double-entry.md`
- 必读本机 Skills（按需）：
  - `C:\Users\19612\.gemini\config\skills\architecture-guardrails\SKILL.md`
  - `C:\Users\19612\.gemini\config\skills\vibe-coding-loop\SKILL.md`
  - `C:\Users\19612\.gemini\config\skills\project-essentials\SKILL.md`
- 现有仓库文件：`.gitignore`、`.env.example`、`.gitattributes`、全套文档均已提交在 `main`。

## Constraints（不要做什么）

- **严禁越界实现业务逻辑**：本阶段**不写** SQLite 建表、**不写** AI 请求、**不写** 18 屏业务 UI（`apps/mobile` 只放最小入口骨架和 `src/adapters` / `src/state` / `src/ui` / `src/composition` 空目录约定文件）。
- **严禁**新建 `utils/` 或 `helpers/`。
- **严禁**把密钥写入任何文件、测试或日志。
- **严禁**提交 `apk/`、`node_modules/`、`.env`、`*.db`。
- **严禁**跳过或放宽 `architecture.test.ts`；单 `.ts/.tsx` 文件 ≤ 400 行。
- **先不要自行合并 PR**：推到 GitHub 并开 PR 触发 CI 后停下，等人工审查通过后再合并。

## 具体交付物

1. **Workspace 与锁文件**：
   - `package.json`（scripts：`test`, `typecheck`, `check`）、`pnpm-workspace.yaml`、`tsconfig.base.json`（`strict: true`）、`pnpm-lock.yaml`（必须提交！）。
   - `packages/core/package.json`、`packages/core/tsconfig.json`（纯 TypeScript，不引 React/Expo）。
   - `apps/mobile/package.json`：初始化最小 Expo / React Native TypeScript 工程（`name: "FlowBook"`、`android.package: "io.github.wisdomkm.flowbook"`），并预留 `src/adapters`、`src/state`、`src/ui`、`src/composition` 占位说明文件。
   - **Android Studio 原生工程就绪**：在 `apps/mobile` 执行 `npx expo prebuild --platform android` 生成 `D:\FlowBook\apps\mobile\android` Gradle 工程；写入本机不进 Git 的 `apps/mobile/android/local.properties`（`sdk.dir=D\:\\DevAndroidSdk`）；在 PowerShell 设置 `$env:JAVA_HOME = "D:\Andiord\jbr"` 后运行 `.\gradlew.bat tasks` 验证 Gradle 工程可被 Android Studio 正常打开（若受网络/环境阻断须按红线 R-3 如实报告，不得编造 PASS）。
   - `apps/web/README.md`（一行说明 V2 PC Web 对账端预留）。
2. **最小核心冒烟模块（`packages/core/src/`）**：
   - `domain/money.ts`：整数最小货币单位 `addMinor` / `subtractMinor` / `formatMinor`（`CNY`/`HKD`/`USD` scale=2，`JPY` scale=0），拒绝非整数或 `NaN`/`Infinity`。
   - `logging/logger.ts`：`AppLogger` 接口、`LogLine.format`（按 `ARCHITECTURE.md` 第 11 节字段顺序，换行转空格）。
   - `logging/logSanitizer.ts`：`LogSanitizer`（剥离 `apiKey`, `api_key`, `authorization`, `token`, `password`, `secret` 等敏感字段键名与值）。
3. **测试与自动化门禁（`packages/core/tests/`）**：
   - `money.test.ts`：验证整数分精确加减（`AC-02`）、JPY 零小数、拒绝浮点入参。
   - `logSanitizer.test.ts`：验证脱敏剥离密钥字段与换行转义（`AC-16` 最小版）。
   - `architecture.test.ts`（Vitest）：扫描全仓 `packages/` 与 `apps/` 源码（跳过 `node_modules`/构建目录），强制检查：
     - **F-01**：`packages/core` 禁止 `import`/`require` `react`、`react-native`、`expo`、`zustand`、`fetch`、`axios`、`sqlite`、`apps/`
     - **F-02**：`apps/mobile/src/ui` 禁止 `import` `expo-sqlite`、`expo-file-system`、`expo-secure-store`、`adapters/` 或调用原始 `fetch(`
     - **F-05**：禁止路径或文件名出现 `/utils/`、`/helpers/`、`utils.ts`、`helpers.ts`
     - **F-06**：所有 `.ts`/`.tsx` 物理行数 ≤ `400`
     - **空 catch**：禁止 `catch { }` 或 `catch (e) { }` 空块
     - **报错信息必须包含修复指引**，指向 `ARCHITECTURE.md` 或 `RULES.md` 对应条款。
4. **一条命令本地门禁与 CI**：
   - `scripts/check.ps1`：按顺序执行 `pnpm typecheck`、`pnpm test`、简单密钥正则快扫（排除 `.env.example` 与测试夹具说明），任一失败立即以非 `0` 退出码结束，并打印中文修复指引。
   - `.github/workflows/ci.yml`：PR / push 时在干净环境用 `pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm test`。
5. **故意违规验证（用完即恢复，不留在提交里！）**：
   - 临时在 `packages/core/src/domain/` 放一个超过边界的违规样例（如 `import 'react'` 或新建 `utils/tmp.ts`），跑 `.\scripts\check.ps1` 确认返回**非 0 退出码**并贴出真实失败输出片段，然后立即删除违规文件并重跑一次干净的 `.\scripts\check.ps1` 退出码 `0`。
6. **GitHub 公开开源（MIT）与 PR CI**：
   - 先再次核对 `git ls-files` 确保零 `.env`、零 `local.properties`、零密钥、零 `*.db`、零 `*.apk`、零 `node_modules/`，且根目录 `LICENSE`（MIT）已在库中。
   - 执行 `gh auth status` 检查本机 GitHub CLI 登录态（未登录则立即停下请用户手动登录，不要猜 token）。
   - 执行 `gh repo create wisdom-km/FlowBook --public --source=. --remote=origin --description "AI-native local-first personal & company double-entry ledger (Android / iOS / Web)"` 创建开源公共仓库（若已存在则仅关联 `origin`）。
   - 先推送 `main` 基线，再推送功能分支 `feat/phase-0-scaffold`，通过 `gh pr create` 创建 PR 触发 `.github/workflows/ci.yml` 真实跑通；**严禁自行合并 PR**。
   - 在交付报告中核查并提醒用户开启 `main` 分支保护（要求 PR + CI 必过）及 GitHub Secret Scanning / Push Protection。
7. **同步文档**：
   - 更新 `AGENTS.md` 命令表里的「上次实测」列（填写真实日期、命令与退出码）。
   - 更新 `SKILL_MAP.md` 中 `architecture-guardrails` / `vibe-coding-loop` 状态与证据。

## Done when（验收标准）

1. `pnpm install --frozen-lockfile` 退出码 `0`，且 `pnpm-lock.yaml` 在 `git ls-files` 中。
2. `.\scripts\check.ps1` 干净执行退出码 `0`（含 `typecheck` + `money.test` + `logSanitizer.test` + `architecture.test` + 基础密钥扫描，0 skip）。
3. 至少贴出 1 次故意违规触发 `.\scripts\check.ps1` 返回非 `0` 退出码的真实输出证据（违规文件已清理）。
4. `D:\FlowBook\apps\mobile\android` 已生成、`local.properties` 仅存在本机且被忽略；`$env:JAVA_HOME = "D:\Andiord\jbr"; .\gradlew.bat tasks` 验证结果已如实贴出（成功贴退出码 0，被阻断按红线 R-3 写 FAIL）。
5. `git ls-files` 中无 `.env`、`local.properties`、`*.db`、`*.apk`、`node_modules/`，含 `LICENSE`。
6. GitHub 公开仓库 `wisdom-km/FlowBook` 已创建并推送 `main` 与 `feat/phase-0-scaffold`，PR 已创建且未自行合并，真实 CI 状态已贴出。
7. 输出完整 `git rev-parse HEAD`、环境版本、以及严格按 `RULES.md` 第 8 节编写的 **G1/G2 门禁表**与三个检查员一句结论。
