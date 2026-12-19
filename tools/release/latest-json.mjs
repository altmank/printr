#!/usr/bin/env node
/**
 * Write latest.json, the self-update manifest the apps read from
 * https://github.com/<repo>/releases/latest/download/latest.json
 *
 *   node tools/release/latest-json.mjs <dir> <version> <owner/repo> [notes-file]
 *
 * <dir> holds the release assets: PrintR-<v>-windows-x64-setup.exe + .sig (Tauri updater, minisign),
 * PrintR-<v>-linux-x86_64.AppImage + .sig, PrintR-<v>-linux-amd64.deb + .sig, and PrintR-<v>-android.apk.
 * The Linux updater tries `linux-x86_64-deb` first when installed from the .deb, then `linux-x86_64` (the AppImage). Desktop reads `platforms` (Tauri updater format); Android reads `android`
 * {version, url, sha256, size} (app/web/src/platform/updates-android.ts). Missing assets are left out.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, version, repo, notesFile] = process.argv.slice(2);
if (!dir || !version || !repo) {
  console.error('usage: latest-json.mjs <dir> <version> <owner/repo> [notes-file]');
  process.exit(2);
}
const url = (name) => `https://github.com/${repo}/releases/download/v${version}/${name}`;
const manifest = {
  version,
  notes: notesFile && existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : `PrintR ${version}`,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  platforms: {},
};
const exe = `PrintR-${version}-windows-x64-setup.exe`;
if (existsSync(join(dir, exe)) && existsSync(join(dir, `${exe}.sig`))) {
  manifest.platforms['windows-x86_64'] = { signature: readFileSync(join(dir, `${exe}.sig`), 'utf8').trim(), url: url(exe) };
}
const signed = (key, name) => {
  if (existsSync(join(dir, name)) && existsSync(join(dir, `${name}.sig`))) {
    manifest.platforms[key] = { signature: readFileSync(join(dir, `${name}.sig`), 'utf8').trim(), url: url(name) };
  }
};
signed('linux-x86_64', `PrintR-${version}-linux-x86_64.AppImage`);
signed('linux-x86_64-deb', `PrintR-${version}-linux-amd64.deb`);
const apk = `PrintR-${version}-android.apk`;
if (existsSync(join(dir, apk))) {
  const bytes = readFileSync(join(dir, apk));
  manifest.android = { version, url: url(apk), sha256: createHash('sha256').update(bytes).digest('hex'), size: statSync(join(dir, apk)).size };
}
if (!manifest.platforms['windows-x86_64'] && !manifest.android) {
  console.error(`no release assets for ${version} in ${dir}`);
  process.exit(1);
}
writeFileSync(join(dir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`latest.json: ${Object.keys(manifest.platforms).join(', ') || '-'}${manifest.android ? ', android' : ''}`);
