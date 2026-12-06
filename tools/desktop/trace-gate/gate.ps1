# Tauri write-schedule regression gate (no label used): dry-mode printr.exe, real core Printer → TauriBleTransport →
# Rust, then core-print's trace-compare against the real Python print P1. Exit 0 = every judged trace passes.
#   pwsh tools/desktop/trace-gate/gate.ps1 [-Exe path] [-Compare]
# Runs: native writeJob with the window in front, native writeJob minimized. -Compare adds the old JS-paced path
# minimized (diagnostic, not judged). The gate uses its own WebView2 profile, so an installed PrintR can keep running.
# Build the exe first: CARGO_TARGET_DIR=out/dev-target pnpm -C app/desktop tauri build --no-bundle
param(
  [string]$Exe,
  [switch]$Compare
)
$ErrorActionPreference = 'Stop'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$Here = $PSScriptRoot
if (-not $Exe) { $Exe = Join-Path $Repo 'out\dev-target\release\printr.exe' }
if (-not (Test-Path $Exe)) { throw "exe not found: $Exe" }
pnpm -C (Join-Path $Repo 'app\web') exec vite build --config (Join-Path $Here 'vite.config.mjs')
if ($LASTEXITCODE) { throw 'harness build failed' }
$Out = Join-Path $Here 'out'
$runs = @(@{ tag = 'native-front'; flags = @() }, @{ tag = 'native-min'; flags = @('--minimized') })
if ($Compare) { $runs += @{ tag = 'jspaced-min'; flags = @('--minimized', '--js-paced'); diag = $true } }
$fail = 0
foreach ($r in $runs) {
  Write-Host "==> $($r.tag)" -ForegroundColor Cyan
  node (Join-Path $Here 'run.mjs') $Exe (Join-Path $Out 'harness.js') $Out printer 1 $r.tag @($r.flags)
  if ($r.diag) { continue }
  # With native writeJob the chunks never reach JS, so the Rust trace is the wire trace that counts.
  $env:TRACE = Join-Path $Out "tauri-$($r.tag)-rust.trace.json"
  pnpm --dir (Join-Path $Repo 'app\core') exec vitest run test/printer/trace-compare
  if ($LASTEXITCODE) { $fail = 1; Write-Host "trace-compare FAILED for $($r.tag)" -ForegroundColor Red }
}
exit $fail
