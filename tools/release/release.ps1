<#
.SYNOPSIS
  Build a PrintR release: Windows installer (NSIS) + signed Android APK + SHA256SUMS in out/release/<version>/.
  Builds from a clean checkout of a commit (default HEAD) in the worktree out/release-src, so uncommitted work in the
  shared tree never ships. Sets the version there. Publishes nothing: it prints the `gh release create` command.
.EXAMPLE
  pwsh tools/release/release.ps1 -Version 0.1.0
  pwsh tools/release/release.ps1 -Version 0.1.1 -SkipAndroid -Commit abc1234
.NOTES
  Android signing key: %USERPROFILE%\.printr\release.jks (alias printr), generated on first use. Its password comes from
  $env:PRINTR_KEYSTORE_PASSWORD, else %USERPROFILE%\.printr\keystore-password.txt (generated with the key).
  Both live OUTSIDE the repo. Back them up: every later APK must be signed with the same key, or phones refuse the update.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
  [switch]$SkipWindows,
  [switch]$SkipAndroid,
  [switch]$Msi,               # also build an MSI (needs WiX; Tauri downloads it)
  [switch]$AllowTypeErrors,   # build even if `tsc` fails (default: a release must typecheck)
  [string]$Commit = 'HEAD',   # what to build; must be committed
  [string]$Jdk,               # JDK 21+; default: found by tools/android/env.ps1
  [string]$Repo = 'altmank/printr'
)
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path "$PSScriptRoot\..\..").Path
$out = Join-Path $repoRoot "out\release\$Version"
function Step($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Run($exe, [string[]]$argv) { & $exe @argv; if ($LASTEXITCODE) { throw "$exe $($argv -join ' ') failed (exit $LASTEXITCODE)" } }
$sw = [Diagnostics.Stopwatch]::StartNew()
. (Join-Path $repoRoot 'tools/android/env.ps1')
if (-not $SkipAndroid) { $Jdk = Find-Jdk21 $Jdk; $env:ANDROID_HOME = Find-AndroidSdk }

# ---------------------------------------------------------------- clean source
# A persistent worktree keeps node_modules, the cargo target and gradle caches between releases; everything else is
# reset to $Commit.
$sha = (git -C $repoRoot rev-parse --verify "$Commit^{commit}")
if ($LASTEXITCODE) { throw "unknown commit $Commit" }
$sha = $sha.Trim()
$root = Join-Path $repoRoot 'out\release-src'
Step "source $sha -> $root"
if (-not (Test-Path (Join-Path $root '.git'))) {
  Run git @('-C', $repoRoot, 'worktree', 'add', '--detach', $root, $sha)
} else {
  Run git @('-C', $root, 'checkout', '--detach', '--force', $sha)
  Run git @('-C', $root, 'clean', '-fdx', '-e', 'node_modules', '-e', 'target', '-e', '.gradle')
}
foreach ($d in 'app\core', 'app\web', 'app\desktop') {
  $pkg = Join-Path $root $d
  if (Test-Path (Join-Path $pkg 'package.json')) { Step "pnpm install $d"; Run pnpm @('-C', $pkg, 'install', '--frozen-lockfile') }
}

# ---------------------------------------------------------------- versions (in the worktree only)
Step "set version $Version"
$parts = $Version.Split('.') | ForEach-Object { [int]$_ }
$versionCode = $parts[0] * 10000 + $parts[1] * 100 + $parts[2]   # 0.1.0 -> 100; monotonic while minor/patch < 100
function Set-InFile($rel, $pattern, $replacement) {
  $p = Join-Path $root $rel
  $text = [IO.File]::ReadAllText($p)
  if (-not [regex]::IsMatch($text, $pattern, 'Multiline')) { throw "version field not found in $rel ($pattern)" }
  [IO.File]::WriteAllText($p, [regex]::Replace($text, $pattern, $replacement, 'Multiline'))
}
Set-InFile 'app/desktop/src-tauri/tauri.conf.json' '^(  "version": )"[^"]*"' "`${1}`"$Version`""
Set-InFile 'app/desktop/package.json' '^(  "version": )"[^"]*"' "`${1}`"$Version`""
Set-InFile 'app/web/package.json' '^(  "version": )"[^"]*"' "`${1}`"$Version`""
Set-InFile 'app/desktop/src-tauri/Cargo.toml' '^(version = )"[^"]*"' "`${1}`"$Version`""
Set-InFile 'app/web/android/app/build.gradle' '^(\s+versionCode )\d+' "`${1}$versionCode"
Set-InFile 'app/web/android/app/build.gradle' '^(\s+versionName )"[^"]*"' "`${1}`"$Version`""

if (-not $AllowTypeErrors) { Step 'typecheck app/web'; Run pnpm @('-C', (Join-Path $root 'app\web'), 'exec', 'tsc', '-p', '.', '--noEmit') }
New-Item -ItemType Directory -Force $out | Out-Null
$artifacts = @()

# ---------------------------------------------------------------- Windows
if (-not $SkipWindows) {
. (Join-Path $repoRoot 'tools/desktop/updater-key.ps1'); Set-UpdaterKeyEnv
  Step 'Windows installer (tauri build)'
  $bundles = if ($Msi) { 'nsis,msi' } else { 'nsis' }
  Run pnpm @('-C', (Join-Path $root 'app\desktop'), 'tauri', 'build', '--bundles', $bundles)
  $bundleDir = Join-Path $root 'app\desktop\src-tauri\target\release\bundle'
  $nsis = Get-ChildItem "$bundleDir\nsis\*_${Version}_*-setup.exe" | Select-Object -First 1
  if (-not $nsis) { throw "No NSIS installer for $Version under $bundleDir\nsis" }
  $dst = Join-Path $out "PrintR-$Version-windows-x64-setup.exe"; Copy-Item $nsis.FullName $dst -Force; $artifacts += $dst
  # Updater signature (minisign) of the same bytes; latest.json embeds it.
  Copy-Item "$($nsis.FullName).sig" "$dst.sig" -Force; $artifacts += "$dst.sig"
  if ($Msi) {
    $msi = Get-ChildItem "$bundleDir\msi\*_${Version}_*.msi" | Select-Object -First 1
    if ($msi) { $dst = Join-Path $out "PrintR-$Version-windows-x64.msi"; Copy-Item $msi.FullName $dst -Force; $artifacts += $dst }
  }
}

# ---------------------------------------------------------------- Android
if (-not $SkipAndroid) {
  $keyDir = Join-Path $env:USERPROFILE '.printr'
  $jks = Join-Path $keyDir 'release.jks'
  $pwFile = Join-Path $keyDir 'keystore-password.txt'
  New-Item -ItemType Directory -Force $keyDir | Out-Null
  $pw = $env:PRINTR_KEYSTORE_PASSWORD
  if (-not $pw -and (Test-Path $pwFile)) { $pw = (Get-Content $pwFile -Raw).Trim() }
  if (-not (Test-Path $jks)) {
    if (-not $pw) {
      $bytes = [byte[]]::new(24); [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
      $pw = [Convert]::ToBase64String($bytes) -replace '[+/=]', 'x'
      Set-Content -NoNewline -Encoding ascii $pwFile $pw
    }
    Step "generate release keystore $jks"
    Run "$Jdk\bin\keytool.exe" @('-genkeypair', '-keystore', $jks, '-alias', 'printr', '-keyalg', 'RSA', '-keysize', '4096',
      '-validity', '10000', '-dname', 'CN=PrintR, O=PrintR', '-storepass', $pw, '-keypass', $pw, '-storetype', 'PKCS12')
    Write-Warning "New signing key: back up $jks and $pwFile. Losing them means users must uninstall to update."
  }
  if (-not $pw) { throw "Keystore exists but no password: set PRINTR_KEYSTORE_PASSWORD or create $pwFile" }
  Step 'Android release APK (signed)'
  $sign = @("-Pandroid.injected.signing.store.file=$($jks -replace '\\','/')", "-Pandroid.injected.signing.store.password=$pw",
            '-Pandroid.injected.signing.key.alias=printr', "-Pandroid.injected.signing.key.password=$pw")
  $buildArgs = @{ Release = $true; GradleArgs = $sign; Jdk = $Jdk }
  & (Join-Path $root 'tools\android\build.ps1') @buildArgs
  $apk = Join-Path $root 'app\web\android\app\build\outputs\apk\release\app-release.apk'
  if (-not (Test-Path $apk)) { throw "No signed APK at $apk (unsigned builds are named app-release-unsigned.apk)" }
  $sdk = $env:ANDROID_HOME
  $apksigner = Get-ChildItem "$sdk\build-tools\*\apksigner.bat" | Sort-Object FullName | Select-Object -Last 1
  if ($apksigner) { $env:JAVA_HOME = $Jdk; Run $apksigner.FullName @('verify', $apk); Write-Host 'apksigner: verified' }
  $dst = Join-Path $out "PrintR-$Version-android.apk"; Copy-Item $apk $dst -Force; $artifacts += $dst
}

# ---------------------------------------------------------------- sums, notes, command
Step 'SHA256SUMS'
$hasher = [Security.Cryptography.SHA256]::Create()
$lines = foreach ($a in $artifacts) {
  $h = ($hasher.ComputeHash([IO.File]::ReadAllBytes($a)) | ForEach-Object { $_.ToString('x2') }) -join ''
  "$h  $(Split-Path $a -Leaf)"
}
$sums = Join-Path $out 'SHA256SUMS'
[IO.File]::WriteAllText($sums, (($lines -join "`n") + "`n"))
$notes = Join-Path $out 'NOTES.md'
if (-not (Test-Path $notes)) {
  @"
PrintR ${Version}: label designer and printer app for the REEKON P1L thermal label printer.

- **Windows**: run ``PrintR-$Version-windows-x64-setup.exe``. It installs per user and adds Start-menu and desktop shortcuts. It prints over Bluetooth LE directly; no pairing needed.
- **Android** (7.0+): install ``PrintR-$Version-android.apk``. Allow "install unknown apps" for your browser or file manager the first time.
- Checksums are in ``SHA256SUMS``.

Built from $($sha.Substring(0, 10)).
"@ | Set-Content -Encoding utf8 $notes
}
Step 'latest.json (self-update manifest)'
Run node @((Join-Path $repoRoot 'tools/release/latest-json.mjs'), $out, $Version, $Repo, $notes)
$artifacts += (Join-Path $out 'latest.json')
if (-not $SkipWindows -and -not $SkipAndroid) {
  Step 'Verify release (updater signature vs pubkey, latest.json vs files)'
  Run node @((Join-Path $repoRoot 'tools/release/verify-release.mjs'), $out, $Version, (Join-Path $repoRoot 'app/desktop/src-tauri/tauri.conf.json'))
}
Write-Host ''
Write-Host "Artifacts in ${out}:" -ForegroundColor Green
foreach ($a in @($artifacts) + @($sums)) { Write-Host ("  {0,-44} {1,8:N1} MB" -f (Split-Path $a -Leaf), ((Get-Item $a).Length / 1MB)) }
$rel = { param($p) ($p.Substring($repoRoot.Length + 1) -replace '\\', '/') }
$files = (@($artifacts) + @($sums) | ForEach-Object { "`"$(& $rel $_)`"" }) -join ' '
Write-Host ''
Write-Host 'Publish (from the repo root, after review):' -ForegroundColor Yellow
Write-Host "gh release create v$Version --repo $Repo --target main --title `"PrintR $Version`" --notes-file `"$(& $rel $notes)`" $files"
Write-Host "Built from $sha. The version bump is applied in out/release-src only."
Write-Host ("Done in {0:N0} s" -f $sw.Elapsed.TotalSeconds)
