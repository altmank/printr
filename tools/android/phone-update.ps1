<#
.SYNOPSIS
  Build a debug APK from a clean checkout of a commit (default HEAD) and install it on the connected phone.
.DESCRIPTION
  Uses the persistent worktree out/phone-src, so uncommitted work in the main tree never reaches the phone.
  The debug signing key (~/.android/debug.keystore) is the same for every build, so the update keeps the app's data.
  Switching between debug and release-signed builds needs an uninstall, which wipes saved labels: this script never does it.
.EXAMPLE
  pwsh tools/android/phone-update.ps1
  pwsh tools/android/phone-update.ps1 -Commit 2e288f7 -Serial <adb-serial>
#>
param(
  [string]$Commit = 'HEAD',
  [string]$Serial,
  [string]$Jdk
)
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path "$PSScriptRoot\..\..").Path
function Step($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Run($exe, [string[]]$argv) { & $exe @argv; if ($LASTEXITCODE) { throw "$exe $($argv -join ' ') failed (exit $LASTEXITCODE)" } }

$sha = (git -C $repoRoot rev-parse --verify "$Commit^{commit}")
if ($LASTEXITCODE) { throw "unknown commit $Commit" }
$sha = $sha.Trim()
$root = Join-Path $repoRoot 'out\phone-src'
Step "source $sha -> $root"
if (-not (Test-Path (Join-Path $root '.git'))) {
  Run git @('-C', $repoRoot, 'worktree', 'add', '--detach', $root, $sha)
} else {
  Run git @('-C', $root, 'checkout', '--detach', '--force', $sha)
  Run git @('-C', $root, 'clean', '-fdx', '-e', 'node_modules', '-e', 'build', '-e', '.gradle')
}
foreach ($d in 'app\core', 'app\web') {
  Step "pnpm install $d"; Run pnpm @('-C', (Join-Path $root $d), 'install', '--frozen-lockfile')
}
$buildArgs = @{ Install = $true }
if ($Serial) { $buildArgs.Serial = $Serial }
if ($Jdk) { $buildArgs.Jdk = $Jdk }
& (Join-Path $root 'tools\android\build.ps1') @buildArgs
if ($LASTEXITCODE) { throw "build.ps1 failed (exit $LASTEXITCODE)" }
Step "installed $($sha.Substring(0, 7))"
