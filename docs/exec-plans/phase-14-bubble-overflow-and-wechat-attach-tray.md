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

## Phase 14.1 审查与修复

这一段是事后补记。Phase 14 原来的气泡契约仍是和修复一起写的，没有先在旧树上取得布局失败。本段新发现的账本、对话和并发缺陷，是先在 `7bc0b2a04f44c6524af285cb449ad597ca8ca19a` 上跑红，再改实现。

### 已确认并修复

- 识图进行中或识别完成后切换账本，确认入账会写进当时的当前账本。修复：草稿带上开始时的 `workspaceId`。`confirmInvoice` 发现当前账本不同就返回 `workspace_mismatch`，不入账、不删草稿。识别返回前如果账本或对话已换，不发布草稿，日志 `scan_rejected` / `context_changed`。
- 识别返回前换了对话，句子会写进新对话。修复：开始时记下会话 id。发布前不一致就不写。`recordChatTurn` 收到 `sessionId` 时只追加到该会话；会话已经不在文件里就跳过，不另建一条。
- 两路识图可以同时跑。修复：公开入口共用一把忙锁。第二路立刻返回「上一张还在识别，请等它结束再试。」并记 `scan_busy`。相册、拍照、PDF 调用内部未加锁函数，避免自己把自己锁死。
- 个人确认卡把金额硬格式化成两位小数。日元 100 会显示成 1.00。解析和格式改到 `packages/core` 的 `parseDecimalToMinor` 与 `formatMinorDigits`。界面按账本 `baseCurrency` 的小数位调用，不再做浮点乘法。
- 公司识图提示词没有「图片未标日期时用今天」。已补上，与个人提示词同一句。
- PDF 小页会被放大到最长边 1440。现改为 `minOf(1f, 1440 / 最长边)`，只缩小、不放大。`promise.reject` 不再把 Java 异常对象交给桥，避免路径进 logcat。`PdfRenderer.close()` 成功时不再二次关闭描述符。
- 返回键原来关不掉附件面板和 PDF 选页。`decideAttachBack` 先关选页，再关面板，否则交给外壳。
- 识票边界失败补 `scan_rejected`，只带 `reason_code`。事件表写在 `ARCHITECTURE.md`。

### 未当成缺陷改

- 一张图对应一张草稿，整批失败才返回错误。成功时下标对应是这份契约里的，不是漏配。
- 同一张卡同步确认两次仍由 `confirmedCards` 挡住。
- 识图不会自动入账，也不会自动切账本。
- 相册拒绝和用户取消都返回空列表，界面当取消。这是 Phase 14 已写明的限制。
- 重启后对话里只留「待确认」句子，卡片和原图不在了。句子本身不含商户、金额和地址。不把这些写进对话 JSON。
- 单页 PDF 确认卡仍显示「票据原图不进入对话」。本轮不加临时 JPEG 文件。

### 先红后绿（新缺陷，不是原来的气泡）

环境：Windows，PowerShell，Node.js v24.13.0，pnpm 10.33.2。工作区 `D:\FlowBook`。命令：

`pnpm exec vitest run tests/phase14ScanRaceContract.test.ts --reporter=verbose`

2026-12-27 在 `7bc0b2a` 上先跑，退出码 1。对照用例「同一账本确认」通过。四条目标断言失败：

- 识图途中切到公司账本再确认：实际 `{ posted: true, reason: null, net: -3850 }`，期望不入账。
- 识别完成后再切到公司账本：同样把 3850 分写进公司净资产。
- 识图途中新建并选中另一则对话：实际 `{ leaked: true, cards: true, ok: true }`，新对话出现「待确认」。
- 第一路还停在视觉调用时再开第二路：200ms 内没有返回，实际 `timeout`。

修复后同一命令退出码 0。11 条相关测试通过（含 `phase14AttachGuards.test.ts` 与原 Phase 14 契约）。这是本轮新缺陷的先红后绿，不能用来声称 Phase 14 当初的气泡修复也是先红后绿。

### 历史气泡

旧提交 `c7f434c` 的 `AiBubble.tsx` 仍有 `calloutBar` 和 `flexFill: { flex: 1 }`。当前树没有 `yoga-layout` 包，`pnpm-lock.yaml` 也没有 `yoga-layout@`。Node 里的 Vitest 量不到 Fabric 两遍布局。没有把「源码里没有 calloutBar」写成布局回归。历史气泡的 M-06 仍是 FAIL。真机也还没复测。

### 依赖审计

2026-12-27 在 `D:\FlowBook` 执行 `pnpm audit --prod`，退出码 1。`11 vulnerabilities found`，`Severity: 9 moderate | 2 high`。路径仍只有三条：`apps__mobile>react-native-svg>css-select>domutils`、`apps__mobile>react-native-svg>css-select>css-what`、`apps__mobile>expo>@expo/fingerprint>minimatch`。没有 `expo-image-picker`。没有新告警，没有把 W-001 扩大到新包。高危两条是 domutils GHSA-42h4-gpjh-8xhf 与 GHSA-67qx-9g9r-35qr。没有执行 `pnpm audit fix`。

## Phase 14.2 专项复核（2026-12-27）

以下记录更新上述历史结论。基线 7bc0b2a，保留 14.1 全部修改和 stash。未动数据库版本、依赖、签名、Release 或主分支。

- F-01 原币从模型到草稿、气泡、确认、转交及批量保留。JPY 按整数，其他支持币按核心精度。识票没有可靠实扣与锁汇输入，禁止推算。未知或缺失币种拒绝生成移动端草稿。跨币种不入账，同币种垫付按实际使用账户校验。
- F-02 在进入选择器时固定账本、会话版本及取消状态。PDF 令牌只在当前任务有效，复用页数，暂时渲染失败可重试，成功消费或取消后不能重放。发布前后均核对归属。历史只保留通用提示。
- F-03/F-04 转交校验目标权限和归档状态，移去原气泡与队列，换归属并清空账户。单笔和批量都核对队列及权威草稿。旧垫付用例先真实登记同 ID 草稿，保留所有原断言并补无来源 ID 拒绝测试。
- F-05 部分。仅在内存关联缓存来源、原页码和总页数。未建立正式附件。现有 attachments 有 page_count，缺单笔选页映射，正式代码只见读取、导出和备份，测试直接插表。待评审方案为确认时把完整原件按账本复制到私有暂存区，逐字节校验，原子改名，附件引用和页码关联随流水事务提交。按原件去重，启动时清理未引用暂存，取消和失败清理缓存。需要迁移、撤销和删除策略、备份恢复与会计导出去重、原件查看授权和异常恢复测试。未经批准不改变正式生命周期。
- F-06 保留现行逐笔提交。重复 ID 预拒绝。失败显示成功前缀、失败位置与未执行数，重新过滤勾选。产品需明确是否改为整批原子。
- F-07 按本轮工程与体验清单归类。S-01 至 S-06 依次为计页复用、图片缺项拒绝、等宽数字、状态码、历史入口、脱敏日志。保留 14.1 的返回键、忙锁、PDF 模块和金额解析。

### 实测与门禁

本地证据在忽略目录 apk/phase-14.2-emulator。red.log 转交 1 失败 5 通过，red2.log 11 失败 6 通过。后续 red3 至 red12 覆盖图片、原币气泡、失效卡、同币垫付、历史提示、PDF 重试、初始会话、反向转交入口、渲染中取消、旧状态与空预览。check5.log 全量检查退出 0，core 105、mobile 157，架构、密钥、版本通过。pnpm audit --prod 退出 1，9 moderate、2 high，仅既有三条路径，W-001 不扩围。仓库无独立 JS lint 脚本。

事后对照在独立 Android 包同屏加载 c7f434c 和当前 AiBubble，相同合成长文、1080×2400、font_scale 1.0 和 1.3。截图 21、23 旧版文字越界，新版收纳。不是历史先红后绿，按 RULES 保留 M-06 FAIL。测试包的网关为本地固定响应，真实模型和真机均未验证。截图 51、53 明细分别为个人两笔共 6.00 CNY、公司一笔 1.50 CNY。独立复审发现并补测无来源垫付、批量缺单卡入口及取消时仍调用网关。G2 仍待人审权限、数据外发和 PDF 方案。G3 未触发。最终构建哈希及 CI 以 PR 和本地独立报告为准。

复测补充：隔离包截图 63–64 模拟 JPY 100 到 CNY 拒绝，69 成功 7、失败 1、未执行 0，71 重试仅剩 1 失败，72 个人明细合计 46.00（含前序 6.00）。74 无图隐藏放大，77 换账无旧状态，78–79 公司向个人转回。截图 65–66 暴露内部错误字段，red13 先失败，映射为核对提示后 mobile 专项 5 文件 44 条通过。未外发票据。真机、原件持久化及真实模型准确率未验收。

94c7671 串行全量 105 + 158 条通过，独立 lintRelease 检出 1 error、28 warnings。red14 先复现相机隐式硬件依赖，清单显式声明 android.hardware.camera 为可选，不改变运行时授权。未压制 lint 或改历史警告。后续最终提交、复测结果和唯一推荐 APK 见 PR #24 与本地验收报告。
