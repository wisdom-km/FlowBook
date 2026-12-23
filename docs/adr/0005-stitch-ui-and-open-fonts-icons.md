# ADR 0005：Google Stitch 18 屏视觉合同、Apple Design 哲学与开源字体/图标

## 背景

产品界面已在 Google Stitch（`projects/5624166700582148188`）完成全部 18 屏高保真原型并落盘至 `D:\flowbook-ui-stitch\`（详见 `DESIGN.md`）。导出的 `code.html` 含有外网 CDN 样式与字体；同时需要选择零版权风险、金融排版精致、体积可控的字体与图标方案。

## 选项

1. 运行时用 WebView 加载 `code.html`，并提取苹果 San Francisco / 苹方字体或提交 MiSans 字体文件。
2. 原生翻译为 React Native `tokens.ts` 与共享组件，运行时零 WebView、零外网 CDN；默认使用「手机系统原生中文字体 + 本地静态打包的开源 `Inter` 金融数字（约 300 KB，SIL OFL 1.1）」，并在设置页支持切换本地打包的开源 `思源黑体 Noto Sans SC`（SIL OFL 1.1，仅 Regular + Bold）；UI 图标采用 `lucide-react-native`，银行/钱包图标采用开源 SVG（`cellier/bank-icon-cn`、`icongo/bank-logos`、`datatrans/payment-logos`）。

## 决定

选 2。Android 表面借用 Apple Design 八原则哲学精神，不声称 Apple HIG 合规。严禁打包闭源苹果字体，公开仓库严禁提交禁止独立分发的非开源品牌字体。

## 后果

V1 浅色主题清爽克制且语义 Token 为 V2 暗黑模式留好接缝；安装包体积轻巧、完全离线可用、零字体法务风险。

## 状态

采纳（2026-12-23）。
