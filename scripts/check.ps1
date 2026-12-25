# FlowBook 本地全量门禁。顺序固定：typecheck、test、密钥扫描。
# 任一失败立即以非 0 退出。不要为了变绿而放宽检查。
$ErrorActionPreference = "Continue"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Stop-Check([string]$Message, [int]$Code) {
  Write-Host $Message
  exit $Code
}

Write-Host ">> pnpm typecheck"
pnpm typecheck
if ($LASTEXITCODE -ne 0) {
  Stop-Check "类型检查失败，退出码 $LASTEXITCODE。修复：在 strict 下修掉类型错误。禁止新增 @ts-ignore 或无理由 as any。见 RULES.md 第 1 节与 tsconfig.base.json。" $LASTEXITCODE
}

Write-Host ">> pnpm test"
pnpm test
if ($LASTEXITCODE -ne 0) {
  Stop-Check "测试失败，退出码 $LASTEXITCODE。修复：按 Vitest 报错改实现。架构违规看报错里的中文修复指引。禁止放宽或删除 architecture.test.ts，禁止 skip/only。见 RULES.md 第 3 节与 ARCHITECTURE.md 第 7、12 节。" $LASTEXITCODE
}

Write-Host ">> node scripts/scan-secrets.mjs"
node scripts/scan-secrets.mjs
if ($LASTEXITCODE -ne 0) {
  Stop-Check "密钥扫描失败，退出码 $LASTEXITCODE。修复：移出密钥，只保留 .env.example 空占位。见 RULES.md 红线 R-1 与 ARCHITECTURE.md 第 11 节。" $LASTEXITCODE
}

Write-Host ">> node scripts/check-release.mjs"
node scripts/check-release.mjs
if ($LASTEXITCODE -ne 0) {
  Stop-Check "版本发布检查失败，退出码 $LASTEXITCODE。修复：让根 package.json、core、mobile、app.json、versionName 与 APP_VERSION 使用同一个 SemVer，CHANGELOG 要有这个版本的标题，并保留 .github/dependabot.yml。见 scripts/check-release.mjs。" $LASTEXITCODE
}

Write-Host "scripts/check.ps1 通过：typecheck + test + 密钥扫描 + 版本发布检查，退出码 0。"
exit 0
