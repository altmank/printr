# Dot-source to find the JDK (21+, Capacitor 8 / AGP 8.13) and the Android SDK without machine-specific paths.
#   . "$PSScriptRoot/env.ps1"; $jdk = Find-Jdk21 $Jdk; $sdk = Find-AndroidSdk
# JDK order: explicit -Jdk, $env:PRINTR_JDK, $env:JAVA_HOME (if 21+), then JDK 21+ folders next to JAVA_HOME or the SDK,
# Eclipse Adoptium / Microsoft / Zulu / Java installs, and Android Studio's bundled JBR.

function Get-JavaMajor([string]$home_) {
  $release = Join-Path $home_ 'release'
  if (-not (Test-Path (Join-Path $home_ 'bin\java.exe')) -and -not (Test-Path (Join-Path $home_ 'bin/java'))) { return 0 }
  if (Test-Path $release) {
    $m = Select-String -Path $release -Pattern 'JAVA_VERSION="(\d+)' | Select-Object -First 1
    if ($m) { return [int]$m.Matches[0].Groups[1].Value }
  }
  return 0
}

function Find-AndroidSdk {
  foreach ($c in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))) {
    if ($c -and (Test-Path (Join-Path $c 'platforms'))) { return (Resolve-Path $c).Path }
  }
  throw 'Android SDK not found: set ANDROID_HOME (see tools/android/README.md)'
}

function Find-Jdk21([string]$Explicit) {
  $direct = @($Explicit, $env:PRINTR_JDK, $env:JAVA_HOME) | Where-Object { $_ }
  foreach ($c in $direct) { if ((Get-JavaMajor $c) -ge 21) { return $c } }
  $roots = @()
  if ($env:JAVA_HOME) { $roots += Split-Path $env:JAVA_HOME -Parent }
  foreach ($s in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT)) { if ($s) { $roots += Split-Path $s -Parent } }
  foreach ($pf in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
    if ($pf) { $roots += @('Eclipse Adoptium', 'Microsoft', 'Java', 'Zulu') | ForEach-Object { Join-Path $pf $_ } }
  }
  $cands = foreach ($r in ($roots | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique)) {
    Get-ChildItem $r -Directory -ErrorAction SilentlyContinue | Where-Object Name -match '^(jdk|zulu|openjdk|temurin)'
  }
  $cands = @($cands | ForEach-Object { $_.FullName })
  if ($env:ProgramFiles) { $cands += Join-Path $env:ProgramFiles 'Android\Android Studio\jbr' }
  $best = $cands | Where-Object { (Get-JavaMajor $_) -ge 21 } | Sort-Object { Get-JavaMajor $_ }, { $_ } | Select-Object -Last 1
  if ($best) { return $best }
  throw 'JDK 21+ not found: install Temurin 21 and set PRINTR_JDK or JAVA_HOME (see tools/android/README.md)'
}
