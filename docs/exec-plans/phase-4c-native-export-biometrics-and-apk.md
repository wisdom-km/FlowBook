# Phase 4C 执行计划：会计包、生物识别、系统分享与 Debug APK

## 口径

Phase 4B-2 已合入 main `112ad220dc6948ec6647f64310d352403ce54d74`。本切片从该提交切出 `feat/phase-4c-native-export-biometrics-and-apk`。18 屏都已存在。本切片接通会计打包、生物识别锁、系统分享与文件选择、本地 Inter 字体，并重新生成 Android 工程后编译 Debug APK。

不引入 SheetJS。Excel 仍用已有的 `fflate` 手写 OpenXML。不打包苹方、San Francisco、MiSans 或任何非 SIL OFL 1.1 字体。不提交 `local.properties`、`*.apk`、`/apk/`、`*.keystore`、`*.db`、`.env`。独立审查针对 `ee7ad083bf770f67e55cf4d87b0e71e7b83952b1`。审查修复按书面指令在本地 `check.ps1` 与远端 `check` 成功后合并。该修复提交不是第二次独立审查。

## 新增依赖

版本来自各包 `package.json`。许可证来自各包 `LICENSE` 首行 “The MIT License (MIT)”。解压体积是包目录内全部文件字节之和，排除该包自己的嵌套 `node_modules`。测量日期 2026-12-24。

| 包 | 版本 | 许可证 | 解压字节 | 用途 | 不采用的做法 |
| --- | --- | --- | --- | --- | --- |
| `expo-local-authentication` | 58.0.3 | MIT | 127046 | 生物识别是否可用、是否通过 | 不自写指纹协议，不用第二套生物识别库 |
| `expo-sharing` | 58.0.25 | MIT | 310637 | 把已写好的缓存文件交给系统分享面板 | 不在应用内做一套分享目标列表 |
| `expo-document-picker` | 58.0.5 | MIT | 112870 | 从系统文件选择器读取 `.flowbook`、`.flowclaim`、CSV、XLSX | 不扫描用户整个存储 |
| `expo-font` | 58.0.12 | MIT | 3069061 | 启动时加载已打包的 Inter | 不从 CDN 拉字体 |

`app.json` 的 plugins 增加 `expo-sharing`（默认关闭分享扩展）、`expo-font`（iOS 两个 ttf；Android 家族 `Inter` 的 400 与 700）和 `expo-local-authentication`（面容说明为中文）。`expo-document-picker` 没有 config plugin。

## 字体

只打包 SIL OFL 1.1 的 Inter，来自 rsms/inter v4.1 的 `extras/ttf`。`assets/fonts/OFL.txt` 4380 字节，正文是 SIL Open Font License 1.1，版权行是 Copyright (c) 2016 The Inter Project Authors。

| 文件 | 字节 |
| --- | --- |
| `Inter-Regular.ttf` | 411640 |
| `Inter-Bold.ttf` | 420428 |
| `OFL.txt` | 4380 |

没有打包 Noto Sans SC。`fontFamilyFor("noto_sans_sc")` 仍是 `undefined`，界面回退系统字体。`fontFamilyFor("system_inter")` 返回 `Inter`。金额组件使用 `Inter-Bold` 且字重仍是 700。启动时 `Font.loadAsync` 与装配并行；失败只记 `font_load_failed` 的 `reason_code`，不挡住账本。

## 行为

- 会计包文件名 `FlowBook-Accountant-<账本名>-<YYYY-MM>.zip`。当前身份不在 `authorizedWorkspaceIds` 里，或账本不是 `company`，都拒绝。个人账本、`sessions.json`、`logs/`、密钥文件不进包。四张表是流水明细、应收应付、项目毛利、报销清单。流水明细表头含「账户」和「借/贷」：`debit` 写「借」，`credit` 写「贷」，账户名来自 `accounts`。报销清单对 `source` 为空的 `reimbursement_link` 写成空字符串，不中止打包。金额单元格是 `formatMinor` 字符串。PDF 以压缩级别 0 放入。成功记 `backup_exported`，`kind` 为 `accountant_pack`，只带 `entries`。
- 生物识别开关写入 `preferences.json`，日志只有 `biometric_lock` 布尔值。`savePreferenceStatus` 先读现有偏好，写回时保留 `biometricLock: current.biometricLock === true`，改字体或隐藏金额不会清掉已开启的锁。开启前必须硬件可用且验证通过。没有硬件时提示可读句子，不锁死。从后台回到前台会重新要求验证。
- 09 打包后走系统分享。15 可分享 `.ics`。16 选择的 CSV / XLSX 进入预览。17 可开关生物识别、分享 `.flowbook`、从文件恢复、导入 `.flowclaim`、分享诊断日志。界面里不再写 “Phase 4C”。

## Android 与审计

`JAVA_HOME=D:\Andiord\jbr`。SDK 自带 CMake 3.22.1 的 Ninja 是 1.10.2，不支持超过 260 字符的路径。pnpm 隔离目录里的目标文件绝对路径实测 364 字符，第一次编译退出码 1，报 `manifest 'build.ninja' still dirty after 100 tries`。把 `expo-modules-core` 的 CMake 暂存改到 `apps/mobile/android/cxx-staging/` 之后，应用模块仍失败，报 `Filename longer than 260 characters`。本机 `LongPathsEnabled` 已是 1。已下载官方 Ninja 1.13.1，替换 `D:\DevAndroidSdk\cmake\3.22.1\bin\ninja.exe`，原文件备份为同目录 `ninja-1.10.2.exe`。这是本机 SDK 工具，不进 Git。Android Studio 若仍调用旧 Ninja，会再次撞上 260 字符限制。

| 项 | 结果 |
| --- | --- |
| `npx expo prebuild --platform android`（`CI=1`） | 退出码 0。生成工程含 `USE_BIOMETRIC`、`USE_FINGERPRINT` 和 `res/font/inter_regular.ttf`、`inter_bold.ttf` |
| `local.properties` | `sdk.dir=D\:\\DevAndroidSdk`。`git check-ignore` 指向 `apps/mobile/android/.gitignore` 第 10 行。不提交 |
| 第一次 `assembleDebug` | 退出码 1（Ninja 1.10.2，路径超过 260） |
| 换 Ninja 1.13.1 后的 `assembleDebug` | 退出码 0。`BUILD SUCCESSFUL in 2m 7s`。当时 APK 170092056 字节 |
| 审查修复后的 `assembleDebug` | 退出码 0。`BUILD SUCCESSFUL in 25s`。`JAVA_HOME=D:\Andiord\jbr` |
| 本地安装包 | `D:\FlowBook\apk\FlowBook-debug.apk`，从 `apps\mobile\android\app\build\outputs\apk\debug\app-debug.apk` 复制 |
| 体积 | 170095926 字节。`git check-ignore` 命中根 `.gitignore` 第 25 行 `/apk/`。Android Studio 打开目录是 `D:\FlowBook\apps\mobile\android`。Debug 变体不把 JS bundle 打进 APK，TypeScript 修复由 Metro 加载 |

`pnpm audit` 在仓库根目录执行，退出码 1。汇总是 11 vulnerabilities found，Severity: 9 moderate | 2 high。没有对结果做 `--fix`，也没有改写这段输出。两条 high 和多数 moderate 来自既有的 `react-native-svg > css-select`，不是本切片新增的四个包。两条 moderate 来自 `expo > @expo/fingerprint > minimatch`。

| 严重度 | 包 | 路径 | 公告 |
| --- | --- | --- | --- |
| high | domutils `>=1.3.0 <=4.0.2` | `apps__mobile>react-native-svg>css-select>domutils` | GHSA-42h4-gpjh-8xhf |
| high | domutils `>=2.8.0 <=4.0.2` | 同上 | GHSA-67qx-9g9r-35qr |
| moderate | minimatch `>=7.0.0 <11.0.1` | `apps__mobile>expo>@expo/fingerprint>minimatch` | GHSA-g3hv-75wg-m249 |
| moderate | minimatch `>=7.4.0 <=11.0.7` | 同上 | GHSA-c859-jr93-m5j4 |
| moderate | css-what `>=3.0.0 <8.1.0` | `apps__mobile>react-native-svg>css-select>css-what` | GHSA-4x64-245j-54h4 |
| moderate | css-what `>=2.0.0 <8.1.0` | 同上 | GHSA-2xp8-p559-r942 |
| moderate | css-what `>=3.0.0 <8.1.0` | 同上 | GHSA-9j36-46c5-8qff |
| moderate | domutils `>=3.1.0 <=4.0.2` | `apps__mobile>react-native-svg>css-select>domutils` | GHSA-qx47-vpjg-465w |
| moderate | domutils `>=1.1.0 <=4.0.2` | 同上 | GHSA-f3vc-4w2g-4762 |
| moderate | domutils `>=1.0.0 <=4.0.2` | 同上 | GHSA-5pwf-qwq7-cwxj |
| moderate | domutils `>=1.5.0 <=4.0.2` | 同上 | GHSA-pvqx-4ghw-x6gp |

## M-10 安全基础 8 条

长期项目且 `[P]` 为是。8 条是 MUST。OWASP ASVS L1 自查是 SHOULD，本切片没有做完整 L1 对照，不把它写成通过。

| # | 结论 | 证据 |
| --- | --- | --- |
| 1 校验不只在界面 | PASS | 个人账本在装配层和 `accountantPackager` 都被拒绝。账期、币种、相对路径和缺失附件在适配器里拒绝。金额用 `formatMinor`，不用浮点 |
| 2 每个请求检查权限，默认拒绝 | PASS | 导出前要求 `authorizedWorkspaceIds` 含当前账本。契约测试先清空授权，确认导出失败，再恢复授权。会计读个人账本仍由既有 `authorizeWorkspace` 拒绝。包内附件按 `workspace_id` 参数查询 |
| 3 参数化 SQL | PASS | `accountantSheets.ts` 与 `accountantPackager.ts` 的 SQL 都用 `?` 占位，没有把描述或路径拼进语句 |
| 4 密钥不进仓库和包 | PASS | 会计包拒绝 `sessions.json`、`logs/`、`secrets.json`、`.env`。`apiKey` 仍只在 SecureStore。`.gitignore` 含 `.env`、`local.properties`、`*.apk`、`/apk/`、`*.keystore`、`*.db`。全量检查里的密钥扫描以 `check.ps1` 退出码为准 |
| 5 花钱的接口有限流和费用上限 | FAIL | 模型调用仍把 `maxOutputTokens` 传给上游，思考档上限仍是 4096 / 6144 / 8192（关思考 3072）。仓库里没有按用户计数的限流，也没有在模型服务商后台设置费用上限。密钥在用户自己的设备上，费用上限要用户到服务商控制台设置。本切片没有把这件事做成产品内门禁 |
| 6 模型输出当不可信输入 | PASS | 本切片没有新的模型执行路径。既有编排仍不执行半截 JSON 的写动作，识图只进待确认。新代码没有 `eval`，没有把模型文本拼进 SQL |
| 7 登录和加密用成熟方案 | PASS | 生物识别走 `expo-local-authentication`，允许系统锁屏密码兜底（`disableDeviceFallback: false`）。密钥走 `expo-secure-store`。没有自写密码哈希或自写加密 |
| 8 错误不泄露内部信息 | PASS | 打包、分享和生物识别的失败句只带异常类名或人话。渲染兜底仍是 `AppErrorBoundary` 的人话加 `request_id`，不展示堆栈 |

M-11 仍是未核实：没有在真机上做恢复演练。按未核实计为 FAIL。

## 真机仍未做（G3）

- 把 Debug APK 装到手机，点开 09 的会计包并在系统分享面板里发出去。
- 打开生物识别锁，确认指纹或面容弹窗，以及没有指纹的机器不会锁死。
- 从文件选择器恢复 `.flowbook`、导入 `.flowclaim` 和 CSV/XLSX。
- 对照 Stitch 稿看像素。本切片没有截图。

## 测试

`apps/mobile/tests/phase4cNativeExportContract.test.ts` 6 个用例，0 skip。公司包是合法 ZIP，四张表名在 XML 里，金额是 `CNY 12.34` 与 `CNY 88.00`，公司 PDF 原字节还在，个人描述、`sessions.json`、`logs/` 和密钥不在包内。个人账本和被清空授权的身份都会被拒绝。开启生物识别后再保存字体和隐藏金额，`readBiometricStatus()` 仍是 `enabled: true`。`source` 为 NULL 的 `reimbursement_link` 可以打包，流水明细 XML 含「账户」「借/贷」以及单元格「借」「贷」。生物识别用内存端口。分享和选文件用内存端口，覆盖 `.ics`、CSV/XLSX、`.flowbook`、`.flowclaim` 和诊断日志。字体名断言没有闭源字体。

`architecture.test.ts` 的目录跳过列表增加 `.cxx` 与 `cxx-staging`。这两处是 Android CMake 产物，里面会出现第三方的 `utils` 路径。源码里的 `utils` / `helpers` 仍然会被拒绝。`build` 本来就在跳过列表里。

`pnpm install --frozen-lockfile` 2026-12-24 退出码 0（Already up to date，508ms）。

`.\scripts\check.ps1` 2026-12-24 审查修复前退出码 0（39 test files，151 tests，0 skip；core 24/85，mobile 15/66）。审查修复后同日再跑退出码 0。typecheck 通过。core 24 test files，85 tests。mobile 15 test files，68 tests。合计 39 test files，153 tests，0 skip。密钥扫描通过。Node 的 `ExperimentalWarning: SQLite` 不是失败。第一次全量检查曾因 `cxx-staging` 里的第三方 `utils` 路径退出码 1，补上目录跳过后重跑为退出码 0。
