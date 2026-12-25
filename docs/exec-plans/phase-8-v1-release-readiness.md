# Phase 8 执行计划：Android IME 避让与 v1.0.0 发布准备

## 口径

Phase 7 已合入 main `0a7282e4b2a11671b9ffc62aa465e58b2ca07d06`（PR #13）。本切片从干净的 main 切出 `feat/phase-8-v1-release-readiness`。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `packages/core/tests/architecture.test.ts` 加行。新测试在 `packages/core/tests/phase8RateLimiter.test.ts` 与 `apps/mobile/tests/phase8ReleaseReadiness.test.ts`。改动的 `.ts` / `.tsx` 最长是 `apps/mobile/src/adapters/ai/openAiGateway.ts`，394 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。不打 tag，不发 GitHub Release，PR 保持 OPEN。

真机键盘目测、真机 `.flowbook` 恢复演练、像素对照都没有做。证据里写「事实：待真机实操」，状态 FAIL。

## 行为

- Android 在 `WindowCompat.setDecorFitsSystemWindows(window, false)` 之后，对 `android.R.id.content` 应用 `WindowInsetsCompat.Type.ime()` 的 bottom。键盘关闭时为 0。`KeyboardSafeView` 在 Android 不再累加 `endCoordinates.height`。iOS 仍用 `KeyboardAvoidingView` 的 `padding`。
- `FlowBottomSheet` 只在 iOS 监听键盘。Android 的 `pad` 保持 0，内容底边距仍是 `Math.max(insets.bottom, 16)`。
- 首页输入改成单行，`returnKeyType="send"`，`onSubmitEditing` 调用发送。可发送时按钮用 `theme.primary`，否则用 `theme.wash`。列表 `keyboardDismissMode="on-drag"`。键盘弹出且列表非空、距底部不超过 48px 时滚到末尾。
- 版本统一为 1.0.0。`versionCode` 为 2。`FLOWBOOK_RELEASE_STORE_FILE` 未设置时 Release 仍用调试签名。
- `APP_VERSION` 与 `DB_SCHEMA_VERSION` 在 `packages/core/src/version.ts`。设置页显示 `流记 v1.0.0 · 数据库结构 v2`。每条落盘日志带 `version`，调用方已有的 `version` 不覆盖。
- 对话和识图发网络前走滑动窗口：默认每分钟 20 次、本地自然日 200 次。超限不发网络，记 `ai_request_rate_limited`，返回 `rate_limited`。探活 `testModelConnection` 不走这个配额。
- `rollbackMigration` 只执行带 `down` 的步骤。V2 的 down 删除索引 `journal_lines_entry_direction` 和两条 `audit_logs` 触发器，不删行。V1 没有 down，拒绝退回 0。
- `installGlobalErrorCapture` 记录 `js_unhandled_error` 与 `js_unhandled_rejection`。字段不含堆栈和异常消息。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 退出码 0。Already up to date，540ms。锁文件没有新包 |
| `.\scripts\check.ps1` | 2026-12-26 退出码 0。typecheck 通过。46 test files，188 tests，0 skip。core 26 files / 93 tests。mobile 20 files / 95 tests。密钥扫描通过。`node scripts/check-release.mjs` 通过：1.0.0。SQLite ExperimentalWarning 不是失败 |
| `pnpm audit --prod` | 2026-12-26 退出码 1。11 条：2 high、9 moderate。没有改锁文件，没有跑 `pnpm audit fix --force`。明细在 `docs/evidence/g3-release-v1.0.0.md` |
| `assembleRelease` | 2026-12-26 退出码 0。`BUILD SUCCESSFUL in 1m 50s`。383 actionable tasks：45 executed，338 up-to-date。Android Bundled 9822ms，3172 modules |
| 本地安装包 | `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83934436 字节。SHA-256 `D7EAF7EF36F4BBED33FAE0DCF8CC5A604EAEF0222106F391BE09BAC09A264B4C` |
| bundle / badging | zip 含 `assets/index.android.bundle`，长度 4061844，压缩后也是 4061844。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |

Phase 7 真机修复包是 83929296 字节，bundle 4056704。本切片没有覆盖那次历史记录的含义，只是换了新的本地安装包。
