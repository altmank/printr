//! Template registry support (docs/registry.md):
//! - `cache_*`: the persistent `RegistryCache` (raw bytes by string key) in <app data>/registry. Core does the fetching
//!   and validation; this only stores bytes. Keys are percent-encoded into flat file names.
//! - `publish_*`: write templates into a local clone of the templates repo and open a PR (or push) with the user's
//!   `gh` login. Desktop only: these commands don't exist in the Android build (Capacitor, not Tauri).
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

const DEFAULT_BRANCH: &str = "main";

fn err(code: &str, detail: impl std::fmt::Display) -> String {
    format!("{code}: {detail}")
}

// ------------------------------------------------------------------ cache

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| err("io", e))?.join("registry");
    std::fs::create_dir_all(&dir).map_err(|e| err("io", e))?;
    Ok(dir)
}

/// Every byte outside [A-Za-z0-9._-] becomes %XX, so any key maps to one safe, reversible file name.
fn encode_key(key: &str) -> String {
    let mut out = String::with_capacity(key.len());
    for b in key.bytes() {
        if b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-' {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    // "." and ".." are not usable file names.
    if out == "." || out == ".." || out.is_empty() {
        out = out.replace('.', "%2E");
        if out.is_empty() {
            out.push_str("%00empty");
        }
    }
    out
}

fn decode_key(name: &str) -> Option<String> {
    if name == "%00empty" {
        return Some(String::new());
    }
    let b = name.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[tauri::command]
/// Raw bytes (an ArrayBuffer in JS). A missing key is the error "not-found: <key>"; the JS side maps it to undefined.
pub fn cache_get(app: AppHandle, key: String) -> Result<tauri::ipc::Response, String> {
    let path = cache_dir(&app)?.join(encode_key(&key));
    match std::fs::read(&path) {
        Ok(bytes) => Ok(tauri::ipc::Response::new(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(err("not-found", key)),
        Err(e) => Err(err("io", e)),
    }
}

#[tauri::command]
pub fn cache_set(app: AppHandle, key: String, bytes: Vec<u8>) -> Result<(), String> {
    let dir = cache_dir(&app)?;
    let name = encode_key(&key);
    // Write then rename, so a crash never leaves a half-written file under the real name.
    let tmp = dir.join(format!("{name}.~tmp"));
    std::fs::write(&tmp, &bytes).map_err(|e| err("io", e))?;
    std::fs::rename(&tmp, dir.join(name)).map_err(|e| err("io", e))
}

#[tauri::command]
pub fn cache_delete(app: AppHandle, key: String) -> Result<(), String> {
    match std::fs::remove_file(cache_dir(&app)?.join(encode_key(&key))) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(err("io", e)),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn cache_keys(app: AppHandle, prefix: String) -> Result<Vec<String>, String> {
    let mut keys = Vec::new();
    for entry in std::fs::read_dir(cache_dir(&app)?).map_err(|e| err("io", e))? {
        let name = entry.map_err(|e| err("io", e))?.file_name();
        let Some(name) = name.to_str() else { continue };
        if name.ends_with(".~tmp") {
            continue;
        }
        if let Some(key) = decode_key(name) {
            if key.starts_with(&prefix) {
                keys.push(key);
            }
        }
    }
    keys.sort();
    Ok(keys)
}

// ------------------------------------------------------------------ publish

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishFile {
    /// Repo-relative path with forward slashes, e.g. "templates/kitchen/jar.json".
    path: String,
    content: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishRequest {
    files: Vec<PublishFile>,
    /// Commit message (first line is also the PR title).
    message: String,
    /// "pr" (default): branch + pull request. "push": commit straight to the default branch.
    #[serde(default)]
    mode: Option<String>,
    /// PR body.
    #[serde(default)]
    body: Option<String>,
    /// Required: "owner/name" or a git URL (https://, ssh://, git@). There is no default repo.
    #[serde(default)]
    repo: Option<String>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishResult {
    mode: String,
    commit: String,
    branch: String,
    /// PR URL in "pr" mode.
    url: Option<String>,
    /// True when nothing changed (files already identical): no commit, no PR.
    unchanged: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishStatus {
    git: bool,
    gh: bool,
    /// gh login, when signed in.
    login: Option<String>,
    repo: String,
    /// "ADMIN" | "MAINTAIN" | "WRITE" | "TRIAGE" | "READ" | null (unknown / no access).
    permission: Option<String>,
    clone_dir: String,
}

fn run(cmd: &str, args: &[&str], cwd: Option<&Path>) -> Result<String, String> {
    let mut c = Command::new(cmd);
    c.args(args);
    if let Some(d) = cwd {
        c.current_dir(d);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashes from the GUI app
    }
    let out = c.output().map_err(|e| err("not-installed", format!("{cmd}: {e}")))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        let msg = String::from_utf8_lossy(&out.stderr);
        Err(err("command-failed", format!("{cmd} {}: {}", args.join(" "), msg.trim())))
    }
}

/// The caller names the repo; there is no default (each user picks their own registry).
fn require_repo(repo: Option<String>) -> Result<String, String> {
    let repo = repo.map(|r| r.trim().to_string()).unwrap_or_default();
    if repo.is_empty() {
        return Err(err("no-repo", "no template repo given: pass \"owner/name\" or a git URL"));
    }
    let is_url = ["https://", "http://", "ssh://", "git@"].iter().any(|p| repo.starts_with(p));
    let part_ok = |p: &str| !p.is_empty() && p != "." && p != ".." && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b));
    let slug_ok = matches!(repo.split('/').collect::<Vec<_>>().as_slice(), [o, n] if part_ok(o) && part_ok(n));
    if is_url || slug_ok { Ok(repo) } else { Err(err("invalid-repo", format!("{repo}: expected \"owner/name\" or a git URL"))) }
}

/// One clone per repo: <app data>/templates/<repo with unsafe bytes as '_'>, e.g. templates/alice_labels.
fn clone_name(repo: &str) -> String {
    let r = repo.trim_end_matches('/').trim_end_matches(".git");
    let r = r.split_once("://").map_or(r, |(_, rest)| rest).trim_start_matches("git@");
    let r = r.strip_prefix("github.com/").or_else(|| r.strip_prefix("github.com:")).unwrap_or(r);
    r.bytes().map(|b| if b.is_ascii_alphanumeric() || b"._-".contains(&b) { b as char } else { '_' }).collect()
}

fn clone_dir(app: &AppHandle, repo: &str) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| err("io", e))?.join("templates").join(clone_name(repo)))
}

/// Remote to clone from: PRINTR_TEMPLATES_REMOTE (tests, any git URL or path) or GitHub via gh.
fn ensure_clone(dir: &Path, repo: &str) -> Result<(), String> {
    if dir.join(".git").exists() {
        return Ok(());
    }
    std::fs::create_dir_all(dir.parent().unwrap_or(dir)).map_err(|e| err("io", e))?;
    let d = dir.to_string_lossy().to_string();
    match std::env::var("PRINTR_TEMPLATES_REMOTE") {
        Ok(url) => run("git", &["clone", &url, &d], None).map(|_| ()),
        Err(_) => run("gh", &["repo", "clone", repo, &d], None).map(|_| ()),
    }
}

/// Repo-relative, forward slashes, no "..", no absolute paths, nothing inside .git.
fn safe_rel(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    // Registry paths are shared between Windows and Linux clones, so reject what only one OS treats as special:
    // drive letters ("C:/x" is two Normal components on Linux) and backslashes.
    let ok = !path.is_empty()
        && !path.contains(':')
        && !path.contains('\\')
        && p.components().all(|c| matches!(c, Component::Normal(_)))
        && !p.components().next().is_some_and(|c| c.as_os_str().eq_ignore_ascii_case(".git"));
    if ok { Ok(p.to_path_buf()) } else { Err(err("invalid-path", path)) }
}

#[tauri::command]
pub fn publish_status(app: AppHandle, repo: Option<String>) -> Result<PublishStatus, String> {
    let repo = require_repo(repo)?;
    let git = run("git", &["--version"], None).is_ok();
    let gh = run("gh", &["--version"], None).is_ok();
    let login = if gh { run("gh", &["api", "user", "--jq", ".login"], None).ok() } else { None };
    let permission = if login.is_some() {
        run("gh", &["repo", "view", &repo, "--json", "viewerPermission", "--jq", ".viewerPermission"], None)
            .ok()
            .filter(|s| !s.is_empty())
    } else {
        None
    };
    let clone_dir = clone_dir(&app, &repo).map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    Ok(PublishStatus { git, gh, login, repo, permission, clone_dir })
}

/// Blocking git/gh work runs on a worker thread so the UI stays responsive.
#[tauri::command]
pub async fn publish_template(app: AppHandle, req: PublishRequest) -> Result<PublishResult, String> {
    tauri::async_runtime::spawn_blocking(move || publish_blocking(&app, req))
        .await
        .map_err(|e| err("internal", e))?
}

fn publish_blocking(app: &AppHandle, req: PublishRequest) -> Result<PublishResult, String> {
    if req.files.is_empty() {
        return Err(err("invalid", "no files"));
    }
    let repo = require_repo(req.repo.clone())?;
    let mode = req.mode.clone().unwrap_or_else(|| "pr".into());
    if mode != "pr" && mode != "push" {
        return Err(err("invalid", format!("mode {mode}")));
    }
    let rels = req.files.iter().map(|f| safe_rel(&f.path)).collect::<Result<Vec<_>, _>>()?;
    let dir = clone_dir(app, &repo)?;
    ensure_clone(&dir, &repo)?;
    let git = |args: &[&str]| run("git", args, Some(&dir));

    // Start from the remote's latest default branch; the clone is ours, so local changes are discarded.
    git(&["fetch", "origin", DEFAULT_BRANCH])?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let branch = if mode == "push" { DEFAULT_BRANCH.to_string() } else { format!("printr/publish-{stamp}") };
    git(&["checkout", "-B", &branch, &format!("origin/{DEFAULT_BRANCH}")])?;
    git(&["reset", "--hard", &format!("origin/{DEFAULT_BRANCH}")])?;

    for (f, rel) in req.files.iter().zip(&rels) {
        let path = dir.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| err("io", e))?;
        }
        std::fs::write(&path, f.content.as_bytes()).map_err(|e| err("io", e))?;
        git(&["add", "--", &rel.to_string_lossy().replace('\\', "/")])?;
    }
    if git(&["diff", "--cached", "--quiet"]).is_ok() {
        let commit = git(&["rev-parse", "HEAD"])?;
        return Ok(PublishResult { mode, commit, branch, url: None, unchanged: true });
    }
    git(&["commit", "-q", "-m", &req.message])?;
    let commit = git(&["rev-parse", "HEAD"])?;

    if mode == "push" {
        git(&["push", "origin", &format!("HEAD:{DEFAULT_BRANCH}")])?;
        return Ok(PublishResult { mode, commit, branch, url: None, unchanged: false });
    }

    // PR: push the branch to origin, or to the user's fork when they can't write to the repo.
    let head = match git(&["push", "-u", "origin", &branch]) {
        Ok(_) => branch.clone(),
        Err(_) => {
            if git(&["remote", "get-url", "fork"]).is_err() {
                run("gh", &["repo", "fork", &repo, "--remote", "--remote-name", "fork"], Some(&dir))?;
            }
            git(&["push", "-u", "fork", &branch])?;
            let login = run("gh", &["api", "user", "--jq", ".login"], None)?;
            format!("{login}:{branch}")
        }
    };
    let title = req.message.lines().next().unwrap_or("Add templates").to_string();
    let body = req.body.clone().unwrap_or_else(|| "Published from PrintR.".into());
    let url = run(
        "gh",
        &["pr", "create", "--repo", &repo, "--base", DEFAULT_BRANCH, "--head", &head, "--title", &title, "--body", &body],
        Some(&dir),
    )?;
    let url = url.lines().last().map(str::to_string);
    Ok(PublishResult { mode, commit, branch, url, unchanged: false })
}

#[cfg(test)]
mod tests {
    #[test]
    fn repo_is_required_and_checked() {
        use super::require_repo;
        assert!(require_repo(None).unwrap_err().starts_with("no-repo:"));
        assert!(require_repo(Some("  ".into())).unwrap_err().starts_with("no-repo:"));
        assert!(require_repo(Some("alice".into())).unwrap_err().starts_with("invalid-repo:"));
        assert!(require_repo(Some("a/b/c".into())).unwrap_err().starts_with("invalid-repo:"));
        assert!(require_repo(Some("../x".into())).unwrap_err().starts_with("invalid-repo:"));
        assert_eq!(require_repo(Some(" alice/my-labels ".into())).unwrap(), "alice/my-labels");
        assert!(require_repo(Some("https://github.com/alice/labels.git".into())).is_ok());
        assert!(require_repo(Some("git@github.com:alice/labels.git".into())).is_ok());
    }

    #[test]
    fn clone_names_are_per_repo() {
        use super::clone_name;
        assert_eq!(clone_name("alice/labels"), "alice_labels");
        assert_eq!(clone_name("https://github.com/alice/labels.git"), "alice_labels");
        assert_eq!(clone_name("git@github.com:alice/labels.git"), "alice_labels");
        assert_ne!(clone_name("alice/labels"), clone_name("bob/labels"));
    }

    use super::*;
    #[test]
    fn key_roundtrip() {
        for k in ["", ".", "..", "a/b c.json", "https://x/y?z=1", "ünï", "%41", "index.json"] {
            let e = encode_key(k);
            assert!(!e.contains('/') && !e.contains('\\') && e != "." && e != "..", "{k} -> {e}");
            assert_eq!(decode_key(&e).as_deref(), Some(k), "{k} -> {e}");
        }
    }
    #[test]
    fn rejects_unsafe_paths() {
        for p in ["", "../x", "/abs", "C:/x", "c:x", "a\\b", ".git/config", "a/../../b"] {
            assert!(safe_rel(p).is_err(), "{p}");
        }
        assert!(safe_rel("templates/a/b.json").is_ok());
    }
}
