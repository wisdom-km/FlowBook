# Phase 14 执行计划：气泡提示条溢出与微信同款附件面板

## 口径

产品源码的上一笔功能提交是 `54f697a91d78b15b62e74e45cda1132af4f08463`。本切片从封版合并 `c7f434c3cac9de2995e35ecd2250e7989270689d`（PR #23，含豁免、ADR 0006 与发布说明）切出 `feat/phase-14-bubble-overflow-and-wechat-attach-tray`。没有把分支重置回 `54f697a`，以免丢掉封版文档。不弹 `stash@{0}`。不改 `packages/core/tests/architecture.test.ts`。不提交 `*.apk`、`/apk/`、keystore 或密钥。版本保持 1.0.0，`versionCode` 保持 2，`DB_SCHEMA_VERSION` 保持 2。不打 `v1.0.0` tag，不发 GitHub Release，PR 保持 OPEN。

只新增一个直接依赖：`expo-image-picker@58.0.10`。PDF 渲染只用 Android SDK 的 `android.graphics.pdf.PdfRenderer`。不跑 `expo prebuild`。

Phase 14 契约是和修复一起写的，然后一次通过。没有先把旧树跑红。M-06 按「回归测试在修之前失败」记 FAIL。真机还没有装这份新 APK。事实：待真机实操。状态 FAIL。

本段先记下根因。下面的改动还没有在真机上复核，不能把气泡溢出写成已经修好。

## 根因

真机日志 `req_1798295855228_27` 与 `req_1798295986596_44`：助手气泡在上方文字很窄、底部绿色提示条很长时，提示条穿出白色气泡的底边框。

`assistant` 容器是 `alignSelf: "flex-start"`，宽度跟着内容走。旧的 `callout` 里面再套一行：`flexDirection: "row"`，提示文字用 `RichLine` 的 `flexFill: { flex: 1 }`（Yoga 里 `flexBasis` 是 0）。第一遍布局按窄宽度低估了折行高度，第二遍把提示条折成 4 行，高度已经大于白色气泡，文字就穿出底边框。

## 行为

- 提示条改成单列。左边框直接画在 `callout` 上：`borderLeftWidth: 3`，圆角 10，内边距水平 10、垂直 7，`overflow: "hidden"`。不再有 `calloutBar` 子 View，提示文字不再传 `inRow`。列表行仍传 `inRow`，`props.inRow ? styles.flexFill : null` 保留。`styles.flexFill` 改为 `{ flexShrink: 1 }`，去掉 `flexBasis: 0`。
- 回复里有列表、提示条、思维链，或带确认卡时，助手容器追加 `width: "92%"`，查账和提示卡不再忽窄忽宽。
- 输入栏左侧「+」展开或收起底部四格：相册、拍摄、账单导入、PDF 票据。展开时收起键盘。图标在加号和关闭之间切换。输入框聚焦时收起面板。账单导入仍打开原有导入预览。侧边栏文案改为「待确认入账」，仍打开待确认列表。
- 相册最多 5 张，质量 0.75，带回 base64。拍摄同样压缩。媒体库权限被拒时返回空列表，上层当成用户取消，不报错。相机权限被拒抛出 `CameraPermissionDenied`，界面显示「没有相机权限。请到系统设置里允许流记使用相机后再试。」
- 识图模型未配置时返回「还没有配置识图模型，请先到「设置 → 识图模型」填写后再试。」个人和小票要求模型只输出纯 JSON：日期、整数分、币种、商户、中文分类、建议账本类型。公司税票同样只输出纯 JSON，金额和税率都是整数。图片没有日期时用 `new Date(now()).toISOString().slice(0, 10)`。
- 识别出的草稿写入内存 `suggestions`。原图 URI 只留在这张 Map 里。对话 JSON 只写草稿张数和入口，不含商户名、金额数字、原图地址或 base64。单张草稿直接打开原图对照确认卡。多张留在对话里。
- 个人确认卡显示金额（元）和日期。元转分用整数字符串拼接，不用浮点乘法。公司确认卡仍核验不含税、税额、价税合计，并保留公私垫付开关。
- 真实 PDF 不超过 5 页时直接识图。超过 5 页只返回页数和建议页，弹出选页抽屉，不在批量确认页里手填总页数或原 PDF 相对路径。选中页再渲染。渲染只读打开，不改原 PDF 字节。单页最长边 1440 像素，白底，JPEG 质量 78。

## 依赖审批

| 包 | 用途 | 许可证 | 解压体积 | 替代方案 |
| --- | --- | --- | --- | --- |
| `expo-image-picker@58.0.10` | 系统相册多选压缩，以及系统相机拍照。直接依赖只此一个 | MIT | 558783 字节（`node_modules/.pnpm/expo-image-picker@58.0.10_expo@58.1.5/node_modules/expo-image-picker`） | 自写相机与相册原生模块。驳回：重复实现系统选择器，还要单独维护权限和压缩 |
| `expo-image-loader@58.0.3` | 上面这个包的传递依赖，没有另加进直接依赖，也没有单独放进白名单 | 随 Expo SDK | 未单独计为新增直接依赖 | 不另装 |

`expo-document-picker` 本来就在白名单里，用来选真实 PDF。PDF 渲染不新增 npm 包。

## 命令

| 项 | 结果 |
| --- | --- |
| 环境 | Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。`JAVA_HOME=D:\Andiord\jbr`，SDK `D:\DevAndroidSdk`。不是真机 |
| `pnpm install --frozen-lockfile` | 2026-12-26 文档写入前退出码 0。Already up to date，516ms。锁文件含 `expo-image-picker@58.0.10` |
| `.\scripts\check.ps1` | 2026-12-26 文档写入前退出码 0。typecheck 通过。55 test files，222 tests，0 skip。core 29 files / 104 tests。mobile 26 files / 118 tests。密钥扫描通过。版本发布检查通过：1.0.0。SQLite ExperimentalWarning 不是失败。写入本段计数后再跑，退出码 0，测试数不变（55 test files，222 tests，0 skip；core 29/104，mobile 26/118）。安装包数字是这次通过之后写入的，没有再跑第三次检查 |
| `assembleRelease` | 2026-12-26 退出码 0。`BUILD SUCCESSFUL in 2m 46s`。383 actionable tasks：58 executed，325 up-to-date。Android Bundled 12094ms，3193 modules。`FlowPdfModule.kt` 与 `expo-image-picker` 58.0.10 进入这次编译。未设置 `FLOWBOOK_RELEASE_STORE_FILE`，仍用调试签名 |
| 本地安装包 | `apk/流记-v1.0.0-release.apk`、`apk/流记-release.apk` 与 `app-release.apk` 都是 84240201 字节。SHA-256 `6F690AE4F61D5910EFEF38F2D1103B45DCB2D328876FBC191BD88215A20F9341` |
| bundle / badging | zip 含 `assets/index.android.bundle`，长度 4140924。`aapt dump badging`：`package: name='io.github.wisdomkm.flowbook' versionCode='2' versionName='1.0.0'`，`application-label:'流记'`，含 `android.permission.CAMERA` |
| Git | `git ls-files "*.apk"` 为空。`stash@{0}` 仍是 `On main: android-studio gradle.properties parallel`，没有弹出 |
| 真机目测 | 事实：待真机实操。状态 FAIL |
| M-06 | 契约与修复同时写入，没有先把旧树跑红。状态 FAIL |
| M-07 | PR 保持 OPEN，独立审查还没有做。状态 FAIL |

改动里最长的 `.ts` / `.tsx` 是 `apps/mobile/src/composition/appController.ts`，398 行。`AiHomeScreen.tsx` 394 行。`openAiGateway.ts` 393 行。都不超过 400 行。
