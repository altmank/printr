# Dot-source before `tauri build` with bundles: the updater artifacts (.sig) need the signing key.
# Reads %USERPROFILE%\.printr\updater.key (+ updater-key-password.txt) unless TAURI_SIGNING_PRIVATE_KEY is already set
# (CI sets it from secrets). The key stays outside the repo.
function Set-UpdaterKeyEnv {
  if ($env:TAURI_SIGNING_PRIVATE_KEY) { return }
  $dir = Join-Path $env:USERPROFILE '.printr'
  $key = Join-Path $dir 'updater.key'
  if (-not (Test-Path $key)) { throw "updater signing key not found at $key (see tools/release/README.md)" }
  $env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content -Raw $key).Trim()
  $pw = Join-Path $dir 'updater-key-password.txt'
  $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = if (Test-Path $pw) { (Get-Content -Raw $pw).Trim() } else { '' }
}
