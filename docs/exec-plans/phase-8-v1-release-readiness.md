# Phase 8 执行计划：Android IME 避让与 v1.0.0 发布准备

## 口径

Phase 7 已合入 main `0a7282e4b2a11671b9ffc62aa465e58b2ca07d06`（PR #13）。本切片从干净的 main 切出 `feat/phase-8-v1-release-readiness`。不新增 npm 或 Gradle 依赖。不改 `pnpm-lock.yaml`。不弹 `stash@{0}`。不向 `packages/core/tests/architecture.test.ts` 加行。新测试在 `packages/core/tests/phase8RateLimiter.test.ts` 与 `apps/mobile/tests/phase8ReleaseReadiness.test.ts`。改动的 `.ts` / `.tsx` 最长是 `apps/mobile/src/adapters/ai/openAiGateway.ts`，388 行。审查修复后的 `phase8ReleaseReadiness.test.ts` 是 358 行。不提交 `*.apk`、`/apk/`、keystore 或密钥。不打 tag，不发 GitHub Release，PR 保持 OPEN。

真机键盘目测、真机 `.flowbook` 恢复演练、像素对照都没有做。证据里写「事实：待真机实操」，状态 FAIL。

## 行为

- Android 在 `WindowCompat.setDecorFitsSystemWindows(window, false)` 之后，对 `android.R.id.content` 应用 `WindowInsetsCompat.Type.ime()` 的 bottom。键盘关闭时为 0。`KeyboardSafeView` 在 Android 不再累加 `endCoordinates.height`。iOS 仍用 `KeyboardAvoidingView` 的 `padding`。
- `FlowBottomSheet` 只在 iOS 监听键盘。Android 的 `pad` 保持 0，内容底边距仍是 `Math.max(insets.bottom, 16)`。
- 首页输入改成单行，`returnKeyType="send"`，`onSubmitEditing` 调用发送。可发送时按钮用 `theme.primary`，否则用 `theme.wash`。列表 `keyboardDismissMode="on-drag"`。键盘弹出且列表非空、距底部不超过 48px 时滚到末尾。
- 版本统一为 1.0.0。`versionCode` 为 2。`FLOWBOOK_RELEASE_STORE_FILE` 未设置时 Release 仍用调试签名。
- `APP_VERSION` 与 `DB_SCHEMA_VERSION` 在 `packages/core/src/version.ts`。设置页显示 `流记 v1.0.0 · 数据库结构 v2`。每条落盘日志带 `version`，调用方已有的 `version` 不覆盖。
- 对话和识图发网络前走滑动窗口：默认每分钟 20 次、本地自然日 200 次。`createAppGraph` 只创建一份 `createAiRateLimiter()`，启动时的网关和保存模型配置后重建的网关共用它，保存配置不会把计数清零。超限不发网络，记 `ai_request_rate_limited`，返回 `rate_limited`。探活 `testModelConnection` 不走这个配额。
- `rollbackMigration` 先把待回退步骤收成带 `down` 的列表，事务里不再重复判断。V2 的 down 删除索引 `journal_lines_entry_direction` 和两条 `audit_logs` 触发器，不删行。V1 没有 down，拒绝退回 0。
- `installGlobalErrorCapture` 由 `appGraph.attachErrorCapture` 挂上。`App.tsx` 不引用 `src/adapters`。request id 自增，同一毫秒不会撞号。它记录 `js_unhandled_error` 与 `js_unhandled_rejection`。字段不含堆栈和异常消息。`addEventListener` 保持在宿主上调用。Hermes 的 `enablePromiseRejectionTracker` 负责 Release 包里的未处理 Promise。卸载后不再写日志。
- 首页在账本或首条消息变化时把「正在看历史」清掉。键盘弹出后下一帧滚到底；列表布局变化时，如果键盘仍开着且没有上滑浏览，再滚一次。
- 四个 Release 签名环境变量只在 `android` 块顶部读一次。未设置 keystore 路径时仍用调试签名。路径已设置但密码或别名有空，构建直接失败，不把空值交给签名配置。
- `scripts/check-release.mjs` 还检查 `versionCode` 大于等于 2、`DB_SCHEMA_VERSION` 等于迁移最高版本、CHANGELOG 标题从行首开始，以及 Dependabot 同时包含 npm 和 github-actions。
- G3 证据是发布前预检，PR 尚未合入 main。缺最终合入提交号或真机结果的项保持 FAIL。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 审查修复后退出码 0。Already up to date，553ms。锁文件没有新包 |
| `.\scripts\check.ps1` | 2026-12-26 审查修复后退出码 0。typecheck 通过。46 test files，191 tests，0 skip。core 26 files / 93 tests。mobile 20 files / 98 tests。密钥扫描通过。`node scripts/check-release.mjs` 通过：1.0.0。SQLite ExperimentalWarning 不是失败 |
| `pnpm audit --prod` | 2026-12-26 在 `5751457` 上退出码 1。11 条：2 high、9 moderate。审查修复没有改锁文件，没有重跑审计，没有跑 `pnpm audit fix --force`。明细在 `docs/evidence/g3-release-v1.0.0.md` |
| `assembleRelease` | 2026-12-26 审查修复后退出码 0。`BUILD SUCCESSFUL in 52s`。383 actionable tasks：26 executed，357 up-to-date。Android Bundled 10670ms，3172 modules |
| 本地安装包 | `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 83936576 字节。SHA-256 `060A22564266999BC0995EA4507E9044E5B3F5FF888A0899F0151F2B2F3080A3` |
| bundle / badging | zip 含 `assets/index.android.bundle`，长度 4063984，压缩后也是 4063984。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |

Phase 7 真机修复包是 83929296 字节，bundle 4056704。本切片没有覆盖那次历史记录的含义，只是换了新的本地安装包。
