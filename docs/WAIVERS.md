# WAIVERS — 门禁豁免记录

没记在这里的不算豁免。规则见 `project-essentials` 的 MANDATORY.md 第 7 节。

- 只有用户明确说出才算豁免；agent 不能自己豁免。
- 「用户原话」照抄，不改写。
- 红线 R-1（密钥不进仓库）、R-2（真实数据不可逆操作前要备份）、R-3（不编造测试或检查结果）不能豁免。
- 权限、网络或没有环境而没跑成，不是豁免。没有用户原话说「这一条先不做」，不能记成 WAIVED。
- 长期项目：每条另写一条 ADR，填在「ADR」列。
- 到期或条件触发后，这一条恢复为 MUST；在「状态」列写「已到期」。

| 编号 | 时间（带时区） | 用户原话 | 豁免哪一条 | 理由 | 风险 | 何时复查 | ADR | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| W-001 | 2026-12-26（Asia/Shanghai，书面确认未记到分钟） | 「确认 pnpm audit --prod 报出的 11 条传递依赖漏洞（react-native-svg -> css-select -> domutils/css-what，以及 expo -> @expo/fingerprint -> minimatch）在当前 FlowBook v1.0.0 产品路径不可达，强升会破坏 Expo SDK 58 依赖对齐，同意在 v1.0.0 豁免并在后续随 Expo SDK 升级跟进修复。」 | M-09 | 2026-12-26 在产品基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 上实跑 `pnpm audit --prod`，退出码 1，11 条（9 moderate，2 high）。用户确认这 11 条在 v1.0.0 产品路径不可达，且强升会破坏 Expo SDK 58 依赖对齐。本豁免只覆盖这一版对这 11 条告警的发布阻断。没有运行 `pnpm audit fix --force`，没有新增依赖，没有改锁文件。 | 告警包仍留在依赖树里。`domutils` 有 2 条 high：深层或很宽的文档会在 `removeSubsets()` 上耗 CPU，嵌套 feed 会在 `getFeed()` 里放大对象。`css-what` 有 3 条 moderate：选择器分隔符再输出、深层选择器或序列化撑爆调用栈。`minimatch` 有 2 条 moderate：glob 放大与 `escape()` 不忠实。若以后把不可信 SVG/CSS 或用户文本交给 `css-select`，或在构建机上用不可信路径喂给 `@expo/fingerprint`，这条豁免不再覆盖那条新路径。 | 下一次升级 Expo SDK 时重跑 `pnpm audit --prod`。告警消失则把本行标成已补齐；仍在则重新请用户决定。未设日历到期日。 | [docs/adr/0006-waive-prod-audit-for-v1.0.0.md](adr/0006-waive-prod-audit-for-v1.0.0.md) | 有效 |

影响范围：仅 FlowBook v1.0.0 的 M-09 发布审计。不豁免 R-1、R-2、R-3，也不豁免 M-10、M-11、M-14 或其他 MUST。后续跟进：随 Expo SDK 升级修复，不在 v1.0.0 强行升级传递依赖。
