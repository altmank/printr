# Tauri write-schedule regression gate (no label used): dry-mode printr.exe, real core Printer → TauriBleTransport →
# Rust, then core-print's trace-compare against the real Python print P1. Exit 0 = both traces pass.
#   pwsh tools/desktop/trace-gate/gate.ps1        (build the exe first: pnpm -C app/desktop build:exe)
$ErrorActionPreference = 'Stop'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$Here = $PSScriptRoot
$Exe = Join-Path $Repo 'app\desktop\src-tauri\target\release\printr.exe'
Get-Process printr -ErrorAction SilentlyContinue | Stop-Process -Force  # a running instance would own the WebView2 debug port
pnpm -C (Join-Path $Repo 'app\web') exec vite build --config (Join-Path $Here 'vite.config.mjs')
if ($LASTEXITCODE) { throw 'harness build failed' }
$Out = Join-Path $Here 'out'
node (Join-Path $Here 'run.mjs') $Exe (Join-Path $Out 'harness.js') $Out printer 1
$fail = 0
foreach ($k in 'js', 'rust') {
  $env:TRACE = Join-Path $Out "tauri-printer-$k.trace.json"
  pnpm --dir (Join-Path $Repo 'app\core') exec vitest run test/printer/trace-compare
  if ($LASTEXITCODE) { $fail = 1; Write-Host "trace-compare FAILED for the $k trace" -ForegroundColor Red }
}
exit $fail
