<#
.SYNOPSIS
  Build the PrintR Android debug APK: web build -> cap sync -> gradle assembleDebug.
.EXAMPLE
  tools/android/build.ps1             # build, print the APK path
  tools/android/build.ps1 -Install    # ...and install + launch on the connected phone
  tools/android/build.ps1 -SkipWeb -Install -Serial <adb-serial>
#>
[CmdletBinding()]
param(
  [switch]$Install,          # adb install -r, then launch
  [switch]$SkipWeb,          # reuse app/web/android/web-dist as is (warns if the sources are newer)
  [switch]$StrictTypes,      # web build with `pnpm build` (tsc + vite); default is vite only, so other lanes' type
                             # errors don't block an APK of the current code
  [switch]$Release,          # assembleRelease instead of assembleDebug (unsigned unless -GradleArgs signs it)
  [string[]]$GradleArgs = @(), # extra gradle args, e.g. android.injected.signing.* (tools/release/release.ps1)
  [string]$Serial = $env:P1L_ADB_SERIAL,
  [string]$Jdk                # JDK 21+; default: PRINTR_JDK, JAVA_HOME or a found install (env.ps1)
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$web = Join-Path $repo 'app\web'
$android = Join-Path $web 'android'
$appId = 'tools.printr.app'

function Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Run($exe, [string[]]$argv) {
  & $exe @argv
  if ($LASTEXITCODE -ne 0) { throw "$exe $($argv -join ' ') failed (exit $LASTEXITCODE)" }
}

. (Join-Path $PSScriptRoot 'env.ps1')
$Jdk = Find-Jdk21 $Jdk
$env:ANDROID_HOME = Find-AndroidSdk
Write-Host "JDK $Jdk | SDK $env:ANDROID_HOME"
$sw = [Diagnostics.Stopwatch]::StartNew()

Push-Location $web
try {
  if (-not (Test-Path 'node_modules')) { Step 'pnpm install'; Run pnpm @('install', '--frozen-lockfile') }
  if (-not $SkipWeb) {
    if ($StrictTypes) { Step 'typecheck (tsc)'; Run pnpm @('exec', 'tsc', '-p', '.', '--noEmit') }
    Step 'web build (vite -> android/web-dist)'; Run pnpm @('exec', 'vite', 'build', '--outDir', 'android/web-dist', '--emptyOutDir')
    # Stamp the bundle so QA (and anyone) can tell which code an installed APK carries.
    $sha = (git -C $repo rev-parse --short HEAD).Trim()
    $dirty = @(git -C $repo status --porcelain -- app/web/src app/core/src).Count
    [ordered]@{ commit = $sha; dirtyFiles = $dirty; builtAt = (Get-Date).ToString('s') } |
      ConvertTo-Json | Set-Content -Encoding utf8 'android\web-dist\build-info.json'
  }
  if (-not (Test-Path 'android\web-dist\index.html')) { throw 'app/web/android/web-dist is missing; run without -SkipWeb' }
  $distTime = (Get-Item 'android\web-dist\index.html').LastWriteTime
  $newer = Get-ChildItem 'src', '..\core\src', 'index.html', 'public' -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object LastWriteTime -gt $distTime | Select-Object -First 3
  if ($newer) { Write-Warning "dist is older than the sources ($($newer.Name -join ', ') ...); drop -SkipWeb to rebuild" }
  Step 'cap sync android'; Run pnpm @('exec', 'cap', 'sync', 'android')
  # The APK must carry exactly this dist.
  $bundled = 'android\app\src\main\assets\public\index.html'
  # .NET read, not Get-FileHash: that module doesn't autoload when PSModulePath points at pwsh 7.
  $same = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path 'android\web-dist\index.html'))) -eq
          [Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path $bundled)))
  if (-not $same) { throw "cap sync did not copy android/web-dist (index.html differs)" }
  if (Test-Path 'android\web-dist\build-info.json') { Write-Host ("web bundle: " + ((Get-Content 'android\web-dist\build-info.json' -Raw | ConvertFrom-Json) | ConvertTo-Json -Compress)) }
} finally { Pop-Location }

Push-Location $android
try {
  $task = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }
  Step "gradle $task (JDK $Jdk)"
  # ~/.gradle/gradle.properties pins JDK 17; a -D on the command line overrides it (README "Gotchas").
  Run '.\gradlew.bat' (@($task, '--console=plain', "-Dorg.gradle.java.home=$($Jdk -replace '\\','/')") + $GradleArgs)
} finally { Pop-Location }

$variant = if ($Release) { 'release' } else { 'debug' }
$apk = Get-ChildItem "$android\app\build\outputs\apk\$variant\*.apk" | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $apk) { throw "No APK under app\build\outputs\apk\$variant" }
Write-Host ("APK: {0} ({1:N1} MB, {2:N0} s)" -f $apk.FullName, ($apk.Length / 1MB), $sw.Elapsed.TotalSeconds) -ForegroundColor Green

if ($Install) {
  if (-not $Serial) {
    # adb refuses to pick when an offline emulator is also listed, so choose the one online device ourselves.
    $online = @(adb devices | Select-String '^(\S+)\s+device$' | ForEach-Object { $_.Matches[0].Groups[1].Value })
    if ($online.Count -eq 1) { $Serial = $online[0] }
    elseif ($online.Count -gt 1) { throw "several devices online ($($online -join ', ')); pass -Serial" }
    else { throw 'no device online (adb devices)' }
  }
  $adbArgs = @('-s', $Serial)
  Step "adb install $($apk.Name) $(if ($Serial) { "-> $Serial" })"
  Run adb ($adbArgs + @('install', '-r', '-g', $apk.FullName))  # -g grants BLE perms (some OEMs block pm grant)
  Run adb ($adbArgs + @('shell', 'am', 'start', '-n', "$appId/.MainActivity"))
}
