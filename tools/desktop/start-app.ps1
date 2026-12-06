<#
.SYNOPSIS
  Starts the PrintR desktop app (Tauri): builds app/desktop's exe when it is missing or older than the sources,
  then launches it. Dev convenience; users install PrintR with the release installer.

.PARAMETER Rebuild   Build even if the exe looks current.
.PARAMETER NoLaunch  Build only.
#>
param([switch]$Rebuild, [switch]$NoLaunch)
$ErrorActionPreference = 'Stop'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

$Desktop = Join-Path $Repo 'app\desktop'
$Exe = Join-Path $Desktop 'src-tauri\target\release\printr.exe'
$Inputs = @('app\web\src', 'app\web\public', 'app\web\index.html', 'app\web\package.json', 'app\core\src',
  'app\desktop\src-tauri\src', 'app\desktop\src-tauri\tauri.conf.json', 'app\desktop\src-tauri\Cargo.toml',
  'app\desktop\src-tauri\capabilities') | ForEach-Object { Join-Path $Repo $_ } | Where-Object { Test-Path $_ }

function Get-Newest {
  $newest = [datetime]::MinValue
  foreach ($p in $Inputs) {
    $items = if ((Get-Item $p).PSIsContainer) { Get-ChildItem $p -Recurse -File } else { Get-Item $p }
    foreach ($i in $items) { if ($i.LastWriteTimeUtc -gt $newest) { $newest = $i.LastWriteTimeUtc } }
  }
  $newest
}

$why = $null
if ($Rebuild) { $why = '-Rebuild' }
elseif (-not (Test-Path $Exe)) { $why = 'no build yet' }
elseif ((Get-Newest) -gt (Get-Item $Exe).LastWriteTimeUtc) { $why = 'sources changed' }

if ($why) {
  if (Get-Process printr -ErrorAction SilentlyContinue) {
    Write-Host '> PrintR is running; close it so the new build can replace it.' -ForegroundColor Yellow
    Get-Process printr | Stop-Process -Force
  }
  Write-Host "> Building PrintR ($why). First build takes ~3 min, later ones well under a minute..." -ForegroundColor Cyan
  if (-not (Test-Path (Join-Path $Desktop 'node_modules'))) { pnpm -C $Desktop install | Out-Host }
  if (-not (Test-Path (Join-Path $Repo 'app\web\node_modules'))) { pnpm -C (Join-Path $Repo 'app\web') install | Out-Host }
  pnpm -C $Desktop run build:exe
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $Exe)) { throw "Build failed (exit $LASTEXITCODE). Read the output above." }
}

if ($NoLaunch) { Write-Host "> Built: $Exe"; exit 0 }
$running = Get-Process printr -ErrorAction SilentlyContinue
if ($running) {
  Write-Host '> PrintR is already running.'
  exit 0
}
Start-Process -FilePath $Exe -WorkingDirectory (Split-Path $Exe)
Write-Host '> PrintR started.'
