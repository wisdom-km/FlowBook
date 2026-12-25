import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const semver =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function read(rel) {
  return readFileSync(path.join(root, rel), "utf8");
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
  const gradle = read("apps/mobile/android/app/build.gradle");
  const versionName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1] ?? "";
  if (versionName !== version) {
    problems.push(
      `apps/mobile/android/app/build.gradle 的 versionName 是「${versionName}」，根 package.json 是「${version}」。修复：把 versionName 改成同一个版本号。`,
    );
  }
  const source = read("packages/core/src/version.ts");
  const appVersion = /export const APP_VERSION = "([^"]+)";/.exec(source)?.[1] ?? "";
  if (appVersion !== version) {
    problems.push(
      `packages/core/src/version.ts 的 APP_VERSION 是「${appVersion}」，根 package.json 是「${version}」。修复：只改这一处运行时常量，让它与根版本号一致。`,
    );
  }
  const changelog = "CHANGELOG.md";
  if (!existsSync(path.join(root, changelog))) {
    problems.push("缺少 CHANGELOG.md。修复：在仓库根目录按 Keep a Changelog 写上 ## [" + version + "]。");
  } else if (!read(changelog).includes(`## [${version}]`)) {
    problems.push(`CHANGELOG.md 没有「## [${version}]」条目。修复：为这个版本补一条给人看的更新说明，不要只贴提交记录。`);
  }
}

if (!existsSync(path.join(root, ".github/dependabot.yml"))) {
  problems.push("缺少 .github/dependabot.yml。修复：为 npm 和 github-actions 加上 weekly 更新配置。");
}

if (problems.length > 0) {
  fail(["版本发布检查没有通过。", ...problems.map((line) => `- ${line}`)]);
}

console.log(`版本发布检查通过：${version} 与 CHANGELOG、Dependabot 一致。`);
