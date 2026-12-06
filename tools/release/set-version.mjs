// node tools/release/set-version.mjs <x.y.z> [repoRoot]
// Sets the PrintR version in tauri.conf.json, Cargo.toml, both package.json files and Android versionName/versionCode
// (major*10000 + minor*100 + patch). Used by .github/workflows/release.yml; release.ps1 does the same in PowerShell.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [version, root = process.cwd()] = process.argv.slice(2);
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? '');
if (!m) throw new Error(`usage: set-version.mjs <x.y.z>  (got ${version})`);
const code = Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
const edits = [
  ['app/desktop/src-tauri/tauri.conf.json', /^( {2}"version": )"[^"]*"/m, `$1"${version}"`],
  ['app/desktop/package.json', /^( {2}"version": )"[^"]*"/m, `$1"${version}"`],
  ['app/web/package.json', /^( {2}"version": )"[^"]*"/m, `$1"${version}"`],
  ['app/desktop/src-tauri/Cargo.toml', /^(version = )"[^"]*"/m, `$1"${version}"`],
  ['app/web/android/app/build.gradle', /^(\s+versionCode )\d+/m, `$1${code}`],
  ['app/web/android/app/build.gradle', /^(\s+versionName )"[^"]*"/m, `$1"${version}"`],
];
for (const [rel, re, rep] of edits) {
  const p = join(root, rel);
  const text = readFileSync(p, 'utf8');
  if (!re.test(text)) throw new Error(`version field not found in ${rel} (${re})`);
  writeFileSync(p, text.replace(re, rep));
}
console.log(`version ${version} (versionCode ${code})`);
