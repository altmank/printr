<#
.SYNOPSIS
  Put the current commit (default HEAD) on every test device: the installed Windows app on this PC and the phone.
  Run after each UX/core milestone. Both builds use clean worktrees, so uncommitted work never ships.
.EXAMPLE
  pwsh tools/update-devices.ps1
  pwsh tools/update-devices.ps1 -SkipPhone
#>
param(
  [string]$Commit = 'HEAD',
  [switch]$SkipDesktop,
  [switch]$SkipPhone
)
$ErrorActionPreference = 'Stop'
$failed = @()
if (-not $SkipDesktop) {
  try { & (Join-Path $PSScriptRoot 'desktop\desktop-update.ps1') -Commit $Commit } catch { Write-Warning "desktop: $_"; $failed += 'desktop' }
}
if (-not $SkipPhone) {
  $online = @(adb devices | Select-String '\tdevice$')
  if ($online.Count -eq 0) { Write-Warning 'phone: no adb device online, skipped'; $failed += 'phone (offline)' }
  else {
    try { & (Join-Path $PSScriptRoot 'android\phone-update.ps1') -Commit $Commit } catch { Write-Warning "phone: $_"; $failed += 'phone' }
  }
}
if ($failed) { Write-Host "update-devices: FAILED $($failed -join ', ')" -ForegroundColor Red; exit 1 }
Write-Host "update-devices: all devices on $((git rev-parse --short $Commit).Trim())" -ForegroundColor Green
