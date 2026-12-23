# ADR 0002：Expo / React Native Monorepo 与复式整数账本引擎

## 背景

产品需 Android 首发、后续同源 iOS，且公司端在 V2 计划推出 PC Web 大屏对账端；同时需要接收系统分享（`ACTION_SEND` 图片/PDF）、自定义后缀 `.flowbook` 唤起、本地 SQLite 与生物识别锁。

## 选项

1. Flutter（Dart）：双端一致性好，但与未来 PC Web 业务复用度不如 TS。
2. Kotlin Multiplatform：原生强，但 iOS 与 Web 成本高。
3. React Native（Expo Prebuild / Dev Client）+ TypeScript `pnpm` Monorepo：Android/iOS 共用，V2 `apps/web` 直接复用 `packages/core`；本地 Android Studio 直接打开原生 Gradle 工程编译调试。

## 决定

选 3。`packages/core` 采用纯 TypeScript 复式记账引擎，金额一律存整数最小货币单位（`amount_minor`），税率存万分比（`tax_rate_bps`），汇率存 `exchange_rate_e6` 并在入账瞬间锁定。以 `workspace_id` 硬边界隔离个人与公司账本。

## 后果

必须使用 Expo Prebuild / Dev Client（不依赖 Expo Go）以支持原生 Intent 与 SQLite；本地需准备 Android Studio、JDK `D:\Andiord\jbr` 与 SDK `D:\DevAndroidSdk`。

## 状态

采纳（2026-12-23）。
