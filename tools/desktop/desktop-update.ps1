<#
.SYNOPSIS
  Build the Windows installer from a clean checkout of a commit (default HEAD) and install it on this PC over the top.
.DESCRIPTION
  Uses the persistent worktree out/desktop-src (cargo target in out/desktop-target), so uncommitted work in the main
  tree never ships. A running installed PrintR is closed gracefully first (WM_CLOSE, like the X button, so the editor
  flushes its autosave), the NSIS setup runs silently per-user (/S: Start menu + desktop shortcut), and the app is
  started again if it was running. User data lives in %LOCALAPPDATA%\tools.printr.app and %APPDATA%\tools.printr.app,
  which the installer does not touch.
.EXAMPLE
  pwsh tools/desktop/desktop-update.ps1
  pwsh tools/desktop/desktop-update.ps1 -Commit 2e288f7 -NoLaunch
#>
param(
  [string]$Commit = 'HEAD',
  [switch]$NoLaunch,      # do not start PrintR after installing (default: start it if it was running)
  [switch]$Launch         # always start PrintR after installing
)
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path "$PSScriptRoot\..\..").Path
function Step($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Run($exe, [string[]]$argv) { & $exe @argv; if ($LASTEXITCODE) { throw "$exe $($argv -join ' ') failed (exit $LASTEXITCODE)" } }
$sw = [Diagnostics.Stopwatch]::StartNew()

# ---------------------------------------------------------------- clean source
$sha = (git -C $repoRoot rev-parse --verify "$Commit^{commit}")
if ($LASTEXITCODE) { throw "unknown commit $Commit" }
$sha = $sha.Trim()
$root = Join-Path $repoRoot 'out\desktop-src'
Step "source $sha -> $root"
if (-not (Test-Path (Join-Path $root '.git'))) {
  Run git @('-C', $repoRoot, 'worktree', 'add', '--detach', $root, $sha)
} else {
  Run git @('-C', $root, 'checkout', '--detach', '--force', $sha)
  Run git @('-C', $root, 'clean', '-fdx', '-e', 'node_modules')
}
foreach ($d in 'app\core', 'app\web', 'app\desktop') {
  Step "pnpm install $d"; Run pnpm @('-C', (Join-Path $root $d), 'install', '--frozen-lockfile')
}

# ---------------------------------------------------------------- build
$env:CARGO_TARGET_DIR = Join-Path $repoRoot 'out\desktop-target'
. (Join-Path $PSScriptRoot 'updater-key.ps1'); Set-UpdaterKeyEnv
Step 'tauri build (nsis)'
Run pnpm @('-C', (Join-Path $root 'app\desktop'), 'tauri', 'build', '--bundles', 'nsis')
$setup = Get-ChildItem (Join-Path $env:CARGO_TARGET_DIR 'release\bundle\nsis') -Filter '*-setup.exe' |
  Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $setup) { throw 'no NSIS setup.exe produced' }
Write-Host "setup: $($setup.FullName) ($([math]::Round($setup.Length / 1MB, 1)) MB)"

# ---------------------------------------------------------------- close the installed app gracefully
$uninstKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\PrintR'
$installDir = if (Test-Path $uninstKey) { (Get-ItemProperty $uninstKey).InstallLocation } else { Join-Path $env:LOCALAPPDATA 'PrintR' }
$installDir = $installDir.Trim('"').TrimEnd('\')
$running = @(Get-Process printr -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($installDir, 'OrdinalIgnoreCase') })
$wasRunning = $running.Count -gt 0
foreach ($p in $running) {
  Step "closing PrintR (pid $($p.Id)) so it saves"
  [void]$p.CloseMainWindow()
  if (-not $p.WaitForExit(8000)) { Write-Warning "pid $($p.Id) did not close in 8 s; stopping it"; Stop-Process -Id $p.Id -Force }
}

# ---------------------------------------------------------------- install over the top
Step "install (silent, per user) -> $installDir"
$proc = Start-Process -FilePath $setup.FullName -ArgumentList '/S' -Wait -PassThru
if ($proc.ExitCode) { throw "setup exited with $($proc.ExitCode)" }
$exe = Join-Path $installDir 'printr.exe'
if (-not (Test-Path $exe)) { throw "installed exe not found at $exe" }
$ver = (Get-ItemProperty $uninstKey -ErrorAction SilentlyContinue).DisplayVersion
Set-Content -Path (Join-Path $installDir 'build-commit.txt') -Value $sha -Encoding ascii
Step "installed PrintR $ver ($($sha.Substring(0, 7))) in $([int]$sw.Elapsed.TotalSeconds) s"

if ($Launch -or ($wasRunning -and -not $NoLaunch)) { Start-Process -FilePath $exe; Write-Host 'started PrintR' }
