# ADR 0006：v1.0.0 豁免 `pnpm audit --prod` 的 11 条传递依赖告警

## 背景

长期档发布门 G3 的 M-09 要求发布前做依赖审计。2026-12-26 在 `D:\FlowBook`、产品基线 `54f697a91d78b15b62e74e45cda1132af4f08463` 上执行 `pnpm audit --prod`，退出码 1。输出是 11 vulnerabilities found，Severity: 9 moderate | 2 high。路径只有三条：`apps__mobile>react-native-svg>css-select>domutils`、`apps__mobile>react-native-svg>css-select>css-what`、`apps__mobile>expo>@expo/fingerprint>minimatch`。锁文件已提交。强行升级这些传递依赖会拆开 Expo SDK 58 的对齐。

## 选项

1. 运行 `pnpm audit fix --force` 或手工升级 `domutils`、`css-what`、`minimatch`，让审计退出码变成 0。
2. 在审计仍为退出码 1 时不发布 v1.0.0。
3. 按用户书面原话，把这 11 条在 v1.0.0 记为豁免，发布时不改依赖；下一次升级 Expo SDK 时再审计并修复。

## 决定

选 3。登记 [W-001](../WAIVERS.md)。用户原话照抄在 `docs/WAIVERS.md`，不改写。不新增依赖，不改 `pnpm-lock.yaml`，不运行 `pnpm audit fix --force`。红线 R-1、R-2、R-3 不在本决定里。

## 后果

v1.0.0 会带着这 11 条已知传递告警发布。产品源码没有直接引用 `css-select`、`domutils`、`css-what`、`@expo/fingerprint` 或 `minimatch`。告警仍然留在安装包或构建工具的依赖树里，直到 Expo SDK 升级后复查。新的产品路径如果把不可信文档交给这些库，必须单独重新评估，不能沿用 W-001。

## 状态

采纳（2026-12-26）。关联豁免 W-001。
