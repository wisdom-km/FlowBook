import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const skipDirs = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".expo",
  ".gradle",
  "Pods",
]);
const textExt = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".yml",
  ".yaml",
  ".md",
  ".ps1",
  ".properties",
  ".xml",
  ".gradle",
  ".kts",
  ".kt",
  ".toml",
  ".txt",
]);
const patterns = [
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[A-Za-z0-9]{36}/,
  /github_pat_[A-Za-z0-9_]{22,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /AIza[0-9A-Za-z_-]{35}/,
  /(password|passwd|secret|api[_-]?key|access[_-]?token|authorization)\s*[:=]\s*['"][^'"\s]{12,}['"]/i,
];

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) {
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

const files = [];
walk(root, files);
const hits = [];
for (const abs of files) {
  const rel = path.relative(root, abs).replaceAll("\\", "/");
  if (rel === ".env.example" || rel.endsWith("/.env.example")) {
    continue;
  }
  if (rel === "pnpm-lock.yaml" || rel.endsWith(".lock")) {
    continue;
  }
  const ext = path.extname(rel).toLowerCase();
  if (!textExt.has(ext)) {
    continue;
  }
  const info = statSync(abs);
  if (info.size > 512 * 1024) {
    continue;
  }
  const text = readFileSync(abs, "utf8");
  if (text.includes("\u0000")) {
    continue;
  }
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (/placeholder|changeme|your-key|example-not-a-secret|fixture/i.test(line)) {
      continue;
    }
    if (patterns.some((pattern) => pattern.test(line))) {
      hits.push(`${rel}:${index + 1}`);
      if (hits.length >= 20) {
        break;
      }
    }
  }
  if (hits.length >= 20) {
    break;
  }
}

if (hits.length > 0) {
  console.error("密钥扫描失败（红线 R-1）。");
  console.error(hits.join("\n"));
  console.error(
    "修复：把密钥移出仓库与日志，只在 .env.example 留空占位。见 RULES.md 第 6 节 N-01 与 ARCHITECTURE.md 第 11 节。不要把真实密钥写进测试夹具。",
  );
  process.exit(1);
}

console.log("密钥扫描通过：未发现私钥、云密钥或硬编码长密钥。");
