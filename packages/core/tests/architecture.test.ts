import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".expo",
  ".gradle",
  ".git",
  "Pods",
  ".cxx",
  "cxx-staging",
]);
const MAX_LINES = 400;
const fetchCall = new RegExp(String.raw`\bfetch\s*\(`);
const emptyCatch = new RegExp(String.raw`catch\s*(?:\(\s*[^)]*\s*\))?\s*\{\s*\}`);
const bareConsole = new RegExp(String.raw`\bconsole\.(?:log|debug|info|warn|error|trace)\s*\(`);
const skippedTest = new RegExp(
  String.raw`\b(?:it|test|describe)\.(?:skip|only)\b|\b(?:xit|xtest|xdescribe)\s*\(`,
);
const webViewOrCdn = new RegExp(
  [
    "react-native-" + "webview",
    "https://" + "cdn.",
    "cdn." + "jsdelivr.net",
    "unpkg." + "com",
    "fonts." + "googleapis.com",
  ].join("|"),
);
const hexColor = /#[0-9A-Fa-f]{3,8}\b/;
const semiBold = /fontWeight:\s*(?:"600"|'600'|600)\b/;

interface SourceFile {
  abs: string;
  rel: string;
  text: string;
}

function toRel(abs: string): string {
  return path.relative(repoRoot, abs).replaceAll("\\", "/");
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(abs, out);
      continue;
    }
    if (entry.isFile()) {
      out.push(abs);
    }
  }
}

function listSourceFiles(): string[] {
  const files: string[] = [];
  for (const top of ["packages", "apps"]) {
    const abs = path.join(repoRoot, top);
    if (statSync(abs, { throwIfNoEntry: false })?.isDirectory()) {
      walk(abs, files);
    }
  }
  return files;
}

function physicalLines(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  const parts = text.split(/\r?\n/);
  const last = parts[parts.length - 1];
  return last === "" ? parts.length - 1 : parts.length;
}

function specifiers(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const spec = match[1];
      if (spec) {
        found.push(spec);
      }
    }
  }
  return found;
}

function coreBan(file: string, spec: string): string | null {
  if (spec === "react" || spec.startsWith("react/")) {
    return "react";
  }
  if (spec === "react-native" || spec.startsWith("react-native/")) {
    return "react-native";
  }
  if (spec === "expo" || spec.startsWith("expo-") || spec.startsWith("@expo/")) {
    return "expo";
  }
  if (spec === "zustand" || spec.startsWith("zustand/")) {
    return "zustand";
  }
  if (spec === "axios" || spec.startsWith("axios/")) {
    return "axios";
  }
  if (spec === "fetch" || spec === "node-fetch" || spec.startsWith("node:fetch")) {
    return "fetch";
  }
  if (spec.toLowerCase().includes("sqlite")) {
    return "sqlite";
  }
  if (spec === "apps" || spec.startsWith("apps/") || spec.includes("/apps/")) {
    return "apps/";
  }
  if (spec.startsWith(".")) {
    const resolved = path.normalize(path.join(path.dirname(file), spec));
    const appsRoot = path.join(repoRoot, "apps");
    if (resolved === appsRoot || resolved.startsWith(appsRoot + path.sep)) {
      return "apps/";
    }
  }
  return null;
}

function adapterImportsUi(file: string, spec: string): boolean {
  const normalized = spec.replaceAll("\\", "/");
  if (
    normalized === "ui" ||
    normalized.startsWith("ui/") ||
    normalized === "apps/mobile/src/ui" ||
    normalized.startsWith("apps/mobile/src/ui/") ||
    normalized.includes("/src/ui/")
  ) {
    return true;
  }
  if (!spec.startsWith(".")) {
    return false;
  }
  const resolved = path.normalize(path.join(path.dirname(file), spec));
  const uiRoot = path.normalize(path.join(repoRoot, "apps", "mobile", "src", "ui"));
  return resolved === uiRoot || resolved.startsWith(uiRoot + path.sep);
}

function uiBan(file: string, spec: string): string | null {
  if (spec === "expo-sqlite" || spec.startsWith("expo-sqlite/")) {
    return "expo-sqlite";
  }
  if (spec === "expo-file-system" || spec.startsWith("expo-file-system/")) {
    return "expo-file-system";
  }
  if (spec === "expo-secure-store" || spec.startsWith("expo-secure-store/")) {
    return "expo-secure-store";
  }
  if (spec === "adapters" || spec.startsWith("adapters/") || spec.includes("/adapters/")) {
    return "adapters/";
  }
  if (spec.startsWith(".")) {
    const resolved = path.normalize(path.join(path.dirname(file), spec));
    const adaptersRoot = path.join(repoRoot, "apps", "mobile", "src", "adapters");
    if (resolved === adaptersRoot || resolved.startsWith(adaptersRoot + path.sep)) {
      return "adapters/";
    }
  }
  return null;
}

function stateBan(file: string, spec: string): string | null {
  if (spec === "expo" || spec.startsWith("expo-") || spec.startsWith("@expo/")) {
    return "expo";
  }
  if (spec.toLowerCase().includes("sqlite")) {
    return "sqlite";
  }
  if (spec === "fetch" || spec === "node-fetch" || spec.startsWith("node:fetch")) {
    return "fetch";
  }
  const normalized = spec.replaceAll("\\", "/");
  if (normalized === "ui" || normalized.startsWith("ui/") || normalized.includes("/src/ui/")) {
    return "ui/";
  }
  if (normalized === "adapters" || normalized.startsWith("adapters/") || normalized.includes("/adapters/")) {
    return "adapters/";
  }
  if (!spec.startsWith(".")) {
    return null;
  }
  const resolved = path.normalize(path.join(path.dirname(file), spec));
  const adaptersRoot = path.join(repoRoot, "apps", "mobile", "src", "adapters");
  const uiRoot = path.join(repoRoot, "apps", "mobile", "src", "ui");
  if (resolved === adaptersRoot || resolved.startsWith(adaptersRoot + path.sep)) {
    return "adapters/";
  }
  if (resolved === uiRoot || resolved.startsWith(uiRoot + path.sep)) {
    return "ui/";
  }
  return null;
}

function isUtilsPath(rel: string): boolean {
  const parts = rel.split("/");
  const base = parts[parts.length - 1] ?? "";
  return (
    parts.some((part) => part.toLowerCase() === "utils" || part.toLowerCase() === "helpers") ||
    base.toLowerCase() === "utils.ts" ||
    base.toLowerCase() === "utils.tsx" ||
    base.toLowerCase() === "helpers.ts" ||
    base.toLowerCase() === "helpers.tsx"
  );
}

function uiStyleBan(rel: string, text: string): string | null {
  if (!rel.startsWith("apps/mobile/src/ui/") || rel.startsWith("apps/mobile/src/ui/tokens/")) {
    return null;
  }
  if (!hexColor.test(text) && !semiBold.test(text)) {
    return null;
  }
  return [
    `UI 令牌违规：${rel}`,
    "ui 除 tokens 外禁止散落十六进制色值，也禁止 fontWeight 600。",
    "修复：改用 apps/mobile/src/ui/tokens/tokens.ts 的语义色，中文强调只用 700。见 DESIGN.md 第 2、3 节与 RULES.md 第 4 节。",
  ].join("\n");
}

function readSources(files: string[]): SourceFile[] {
  return files
    .filter((abs) => abs.endsWith(".ts") || abs.endsWith(".tsx"))
    .map((abs) => ({
      abs,
      rel: toRel(abs),
      text: readFileSync(abs, "utf8"),
    }));
}

function collectProblems(allFiles: string[], sources: SourceFile[]): string[] {
  const problems: string[] = [];
  for (const abs of allFiles) {
    const rel = toRel(abs);
    if (isUtilsPath(rel)) {
      problems.push(
        [
          `F-05 违规：${rel}`,
          "路径或文件名落在 utils/helpers。",
          "修复：删掉该路径，把代码放到 domain、application、logging、adapters、state、ui 或 composition。见 ARCHITECTURE.md 第 6 节与第 7 节 F-05，RULES.md 第 1 节。",
        ].join("\n"),
      );
    }
  }
  for (const source of sources) {
    const lines = physicalLines(source.text);
    if (lines > MAX_LINES) {
      problems.push(
        [
          `F-06 违规：${source.rel} 有 ${lines} 行`,
          "单个 .ts/.tsx 物理行数超过 400。",
          "修复：拆成多个模块，每个文件不超过 400 行。见 ARCHITECTURE.md 第 7 节 F-06，RULES.md 第 1 节。",
        ].join("\n"),
      );
    }
    if (emptyCatch.test(source.text)) {
      problems.push(
        [
          `空 catch 违规：${source.rel}`,
          "发现空的 catch 块。",
          "修复：不要吞掉错误。失败要记带 request_id 的日志，或把结构化原因交回上层。见 RULES.md 第 1 节与第 2 节 L-01，ARCHITECTURE.md 第 11 节。",
        ].join("\n"),
      );
    }
    if (skippedTest.test(source.text)) {
      problems.push(
        [
          `跳过测试违规：${source.rel}`,
          "发现 skip 或 only。",
          "修复：删掉 skip/only，让检查真实失败或通过。见 RULES.md 第 3 节。",
        ].join("\n"),
      );
    }
    if (webViewOrCdn.test(source.text)) {
      problems.push(
        [
          `F-07 违规：${source.rel}`,
          "发现 WebView 或运行时外网 CDN。",
          "修复：去掉 WebView 和外网字体/图标/Tailwind CDN，改用本地原生渲染与开源资源。见 ARCHITECTURE.md 第 7 节 F-07，RULES.md 第 4 节。",
        ].join("\n"),
      );
    }
    if (source.rel.startsWith("packages/core/") && bareConsole.test(source.text)) {
      problems.push(
        [
          `L-02 违规：${source.rel}`,
          "packages/core 出现裸 console 调用。",
          "修复：删掉 console，改用注入的 AppLogger，并带 request_id。见 RULES.md 第 2 节 L-02，ARCHITECTURE.md 第 11 节。",
        ].join("\n"),
      );
    }
    if (source.rel.startsWith("packages/core/") && fetchCall.test(source.text)) {
      problems.push(
        [
          `F-01 违规：${source.rel} 直接调用了 fetch`,
          "核心不能发起网络请求。",
          "修复：删掉 fetch 调用。网络只能留在 apps/mobile/src/adapters。见 ARCHITECTURE.md 第 3 节依赖允许矩阵与第 7 节 F-01，RULES.md 第 1 节。",
        ].join("\n"),
      );
    }
    if (source.rel.startsWith("apps/mobile/src/ui/") && fetchCall.test(source.text)) {
      problems.push(
        [
          `F-02 违规：${source.rel} 直接调用了 fetch`,
          "界面不能发起网络请求。",
          "修复：把请求移到 apps/mobile/src/adapters，界面只接收 DTO 和 Result。见 ARCHITECTURE.md 第 3 节与第 7 节 F-02，RULES.md 第 6 节 N-04。",
        ].join("\n"),
      );
    }
    if (source.rel.startsWith("apps/mobile/src/state/") && fetchCall.test(source.text)) {
      problems.push(
        [
          `依赖方向违规：${source.rel} 直接调用了 fetch`,
          "state 不能发起网络请求。",
          "修复：删掉 fetch。state 只依赖 @flowbook/core 与 zustand。见 ARCHITECTURE.md 第 3 节与第 6 节。",
        ].join("\n"),
      );
    }
    const styleBan = uiStyleBan(source.rel, source.text);
    if (styleBan) {
      problems.push(styleBan);
    }
    for (const spec of specifiers(source.text)) {
      if (source.rel.startsWith("packages/core/")) {
        const ban = coreBan(source.abs, spec);
        if (ban) {
          problems.push(
            [
              `F-01 违规：${source.rel} 引用了 ${ban}（${spec}）`,
              "packages/core 只能使用纯 TypeScript 标准库。",
              "修复：删除该 import/require。不要引用 react、react-native、expo、zustand、fetch、axios、sqlite 或 apps/。见 ARCHITECTURE.md 第 3 节依赖允许矩阵与第 7 节 F-01，RULES.md 第 1 节。",
            ].join("\n"),
          );
        }
      }
      if (source.rel.startsWith("apps/mobile/src/adapters/") && adapterImportsUi(source.abs, spec)) {
        problems.push(
          [
            `依赖方向违规：${source.rel} 引用了 apps/mobile/src/ui（${spec}）`,
            "adapters 不能依赖界面。",
            "修复：删掉这个 import/require。界面组件留在 apps/mobile/src/ui；adapters 只依赖 packages/core 的端口和平台 IO；两者的装配放在 apps/mobile/src/composition。见 ARCHITECTURE.md 第 3 节依赖允许矩阵。",
          ].join("\n"),
        );
      }
      if (source.rel.startsWith("apps/mobile/src/ui/")) {
        const ban = uiBan(source.abs, spec);
        if (ban) {
          problems.push(
            [
              `F-02 违规：${source.rel} 引用了 ${ban}（${spec}）`,
              "ui 不能打开数据库、碰密钥存储、直接读文件或依赖 adapters。",
              "修复：把 IO 移到 apps/mobile/src/adapters，由 composition 装配。界面只接收普通 DTO。见 ARCHITECTURE.md 第 3 节与第 7 节 F-02，RULES.md 第 6 节 N-04。",
            ].join("\n"),
          );
        }
      }
      if (source.rel.startsWith("apps/mobile/src/state/")) {
        const ban = stateBan(source.abs, spec);
        if (ban) {
          problems.push(
            [
              `依赖方向违规：${source.rel} 引用了 ${ban}（${spec}）`,
              "state 不能依赖 ui、adapters、expo 或 sqlite。",
              "修复：删掉这个 import/require。state 只依赖 @flowbook/core 与 zustand。见 ARCHITECTURE.md 第 3 节与第 6 节。",
            ].join("\n"),
          );
        }
      }
    }
  }
  return problems;
}

describe("architecture gate", () => {
  it("rejects boundary, size, empty catch, utils, and skipped tests", () => {
    const allFiles = listSourceFiles();
    const sources = readSources(allFiles);
    expect(sources.length).toBeGreaterThan(0);
    const problems = collectProblems(allFiles, sources);
    expect(problems).toEqual([]);
  });
});
