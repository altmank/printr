#!/usr/bin/env node
// Release gate: checks what installed apps will trust before anything is uploaded.
//   node tools/release/verify-release.mjs <release-dir> <version> [tauri.conf.json]
// - The Windows setup .sig is a valid minisign (Tauri updater) signature of the setup exe, made by the key whose
//   pubkey is in tauri.conf.json (key id, file signature, trusted comment), and it fails against another file.
// - Same for the Linux AppImage and .deb when they are present.
// - latest.json: version matches; windows/linux signatures are the .sig files; android sha256/size match the APK.
// Exits 1 with the reasons on any failure.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const [dir, version, conf = join(here, '../../app/desktop/src-tauri/tauri.conf.json')] = process.argv.slice(2);
if (!dir || !version) {
  console.error('usage: verify-release.mjs <release-dir> <version> [tauri.conf.json]');
  process.exit(2);
}

const b64 = (s) => Buffer.from(s.trim(), 'base64');
const fails = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) fails.push(what);
};

/** Minisign verify (Ed25519; 'ED' = BLAKE2b-512 prehashed, 'Ed' = legacy pure). */
function minisign(data, sigB64, pubB64) {
  const pk = b64(b64(pubB64).toString().split('\n')[1]); // 'Ed' + key id(8) + key(32)
  const lines = b64(sigB64).toString().split('\n');
  const sig = b64(lines[1]); // alg(2) + key id(8) + signature(64)
  const trusted = lines[2].replace(/^trusted comment: /, '');
  const global = b64(lines[3]);
  const key = crypto.createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pk.subarray(10, 42)]),
    format: 'der',
    type: 'spki',
  });
  const alg = sig.subarray(0, 2).toString();
  const msg = alg === 'ED' ? crypto.createHash('blake2b512').update(data).digest() : data;
  return {
    keyId: sig.subarray(2, 10).equals(pk.subarray(2, 10)),
    file: crypto.verify(null, msg, key, sig.subarray(10, 74)),
    trusted: crypto.verify(null, Buffer.concat([sig.subarray(10, 74), Buffer.from(trusted)]), key, global),
    comment: trusted,
  };
}

const pub = JSON.parse(readFileSync(conf, 'utf8')).plugins.updater.pubkey;
const exe = join(dir, `PrintR-${version}-windows-x64-setup.exe`);
const apk = join(dir, `PrintR-${version}-android.apk`);
const sigFile = readFileSync(`${exe}.sig`, 'utf8');
const exeBytes = readFileSync(exe);

const v = minisign(exeBytes, sigFile, pub);
check(v.keyId, 'setup .sig key id matches tauri.conf.json pubkey');
check(v.file, 'setup .sig verifies the setup exe');
check(v.trusted, `setup .sig trusted comment verifies (${v.comment.replace(/\t/g, ' ')})`);
check(v.comment.includes(`version:${version}`), `trusted comment names version ${version}`);
check(!minisign(Buffer.concat([exeBytes, Buffer.from([0])]), sigFile, pub).file, 'setup .sig rejects a modified exe');

const linux = [
  ['linux-x86_64', `PrintR-${version}-linux-x86_64.AppImage`],
  ['linux-x86_64-deb', `PrintR-${version}-linux-amd64.deb`],
];
for (const [, name] of linux) {
  let bytes;
  try { bytes = readFileSync(join(dir, name)); } catch { continue; }
  let sig;
  try { sig = readFileSync(join(dir, `${name}.sig`), 'utf8'); } catch { check(name.endsWith('.deb'), `${name}.sig exists`); continue; }
  const l = minisign(bytes, sig, pub);
  check(l.keyId && l.file && l.trusted, `${name} .sig verifies with the tauri.conf.json pubkey`);
  check(l.comment.includes(`version:${version}`), `${name} .sig trusted comment names version ${version}`);
}

const latest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
check(latest.version === version, `latest.json version is ${version}`);
const win = latest.platforms?.['windows-x86_64'];
check(win?.signature?.trim() === sigFile.trim(), 'latest.json windows signature equals the .sig file');
check(win?.url?.endsWith(`/v${version}/PrintR-${version}-windows-x64-setup.exe`), 'latest.json windows url points at this setup exe');
for (const [key, name] of linux) {
  let sig;
  try { sig = readFileSync(join(dir, `${name}.sig`), 'utf8'); } catch { check(!latest.platforms?.[key], `latest.json has no ${key} without its .sig`); continue; }
  check(latest.platforms?.[key]?.signature?.trim() === sig.trim(), `latest.json ${key} signature equals the .sig file`);
  check(latest.platforms?.[key]?.url?.endsWith(`/v${version}/${name}`), `latest.json ${key} url points at ${name}`);
}
const a = latest.android;
const apkSha = crypto.createHash('sha256').update(readFileSync(apk)).digest('hex');
check(a?.version === version, `latest.json android version is ${version}`);
check(a?.sha256 === apkSha, 'latest.json android sha256 matches the APK');
check(a?.size === statSync(apk).size, 'latest.json android size matches the APK');
check(a?.url?.endsWith(`/v${version}/PrintR-${version}-android.apk`), 'latest.json android url points at this APK');

if (fails.length) {
  console.error(`\n${fails.length} release check(s) failed`);
  process.exit(1);
}
console.log('\nrelease verified');
