import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const semver =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function read(rel) {
  return readFileSync(path.join(root, rel), "utf8");
}

function readOrNull(rel) {
  try {
    return read(rel);
  } catch {
    return null;
  }
}

function fail(lines) {
  console.error(lines.join("\n"));
  process.exit(1);
}

const problems = [];
let version = "";
try {
  version = JSON.parse(read("package.json")).version;
} catch {
  problems.push("读不到根 package.json 的 version。修复：在仓库根目录运行，并写上合法的 version。");
}

if (!semver.test(version)) {
  problems.push(
    `根 package.json 的 version「${version}」不是语义化版本。修复：改成 MAJOR.MINOR.PATCH，例如 1.0.0。见 https://semver.org/`,
  );
}

function expectJson(rel, pick, label) {
  let found = "";
  try {
    found = pick(JSON.parse(read(rel)));
  } catch {
    problems.push(`读不到 ${rel}。修复：保留该文件，并把 ${label} 写成与根 package.json 相同的 ${version}。`);
    return;
  }
  if (found !== version) {
    problems.push(`${rel} 的 ${label} 是「${found}」，根 package.json 是「${version}」。修复：两边写成同一个版本号。`);
  }
}

if (semver.test(version)) {
  expectJson("packages/core/package.json", (json) => json.version, "version");
  expectJson("apps/mobile/package.json", (json) => json.version, "version");
  expectJson("apps/mobile/app.json", (json) => json.expo?.version, "expo.version");
  const gradlePath = "apps/mobile/android/app/build.gradle";
  const gradle = readOrNull(gradlePath);
  if (gradle === null) {
    problems.push(`读不到 ${gradlePath}。修复：保留该文件，并把 versionName 写成 ${version}，versionCode 写成大于等于 2 的正整数。`);
  } else {
    const versionName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1] ?? "";
    if (versionName !== version) {
      problems.push(
        `${gradlePath} 的 versionName 是「${versionName}」，根 package.json 是「${version}」。修复：把 versionName 改成同一个版本号。`,
      );
    }
    const versionCodeText = /versionCode\s+(\d+)/.exec(gradle)?.[1] ?? "";
    const versionCode = Number(versionCodeText);
    if (!Number.isInteger(versionCode) || versionCode < 2) {
      problems.push(
        `${gradlePath} 的 versionCode 是「${versionCodeText || "缺失"}」，必须是大于等于 2 的正整数。修复：改成 2 或更大，才能覆盖安装旧的 versionCode 1。`,
      );
    }
  }
  const versionPath = "packages/core/src/version.ts";
  const source = readOrNull(versionPath);
  const migrationPath = "apps/mobile/src/adapters/sqlite/migrations.ts";
  const migrations = readOrNull(migrationPath);
  if (source === null) {
    problems.push(`读不到 ${versionPath}。修复：保留 APP_VERSION 与 DB_SCHEMA_VERSION，并让 APP_VERSION 等于 ${version}。`);
  } else {
    const appVersion = /export const APP_VERSION = "([^"]+)";/.exec(source)?.[1] ?? "";
    if (appVersion !== version) {
      problems.push(
        `${versionPath} 的 APP_VERSION 是「${appVersion}」，根 package.json 是「${version}」。修复：只改这一处运行时常量，让它与根版本号一致。`,
      );
    }
    const schemaText = /export const DB_SCHEMA_VERSION = (\d+);/.exec(source)?.[1] ?? "";
    const foundVersions = migrations === null ? [] : [...migrations.matchAll(/version:\s*(\d+)/g)].map((match) => Number(match[1]));
    const highest = foundVersions.length === 0 ? null : Math.max(...foundVersions);
    if (migrations === null) {
      problems.push(`读不到 ${migrationPath}。修复：保留迁移步骤，并让 DB_SCHEMA_VERSION 等于其中最高的 version。`);
    } else if (schemaText !== String(highest)) {
      problems.push(
        `${versionPath} 的 DB_SCHEMA_VERSION 是「${schemaText || "缺失"}」，${migrationPath} 的最高 version 是「${highest}」。修复：两边写成同一个整数。`,
      );
    }
  }
  const changelog = "CHANGELOG.md";
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const heading = new RegExp(`^## \\[${escaped}\\]`, "m");
  if (!existsSync(path.join(root, changelog))) {
    problems.push("缺少 CHANGELOG.md。修复：在仓库根目录按 Keep a Changelog 写上 ## [" + version + "]。");
  } else if (!heading.test(read(changelog))) {
    problems.push(`CHANGELOG.md 没有行首的「## [${version}]」条目。修复：为这个版本补一条给人看的更新说明，标题必须从行首开始，不要只贴提交记录。`);
  }
}

const dependabotPath = ".github/dependabot.yml";
const dependabot = readOrNull(dependabotPath);
if (dependabot === null) {
  problems.push(`缺少 ${dependabotPath}。修复：为 npm 和 github-actions 加上 weekly 更新配置。`);
} else {
  if (!dependabot.includes("package-ecosystem: npm")) {
    problems.push(`${dependabotPath} 没有 package-ecosystem: npm。修复：为目录 / 加上 npm 的 weekly 更新。`);
  }
  if (!dependabot.includes("package-ecosystem: github-actions")) {
    problems.push(`${dependabotPath} 没有 package-ecosystem: github-actions。修复：为目录 / 加上 github-actions 的 weekly 更新。`);
  }
}

if (problems.length > 0) {
  fail(["版本发布检查没有通过。", ...problems.map((line) => `- ${line}`)]);
}

console.log(`版本发布检查通过：${version} 与 CHANGELOG、Dependabot 一致。`);
