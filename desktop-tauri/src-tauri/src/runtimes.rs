//! yt-dlp needs a JavaScript runtime (Node 22+, Deno or Bun) to unlock YouTube streams. An app
//! opened from Finder gets a bare PATH (/usr/bin:/bin:/usr/sbin:/sbin), so Node from Homebrew,
//! nvm, fnm, Volta, asdf or mise is invisible to the backend. This finds the newest Node >= 22 in
//! the usual install places and hands it to the backend as COLLEGE_OS_JS_RUNTIME, with its folder
//! added to PATH.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const MIN_NODE_MAJOR: u32 = 22;

fn node_exe() -> &'static str {
    if cfg!(windows) { "node.exe" } else { "node" }
}

/// Every place a node binary usually lives, PATH first.
fn candidates() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    if let Some(path) = std::env::var_os("PATH") {
        out.extend(std::env::split_paths(&path).map(|d| d.join(node_exe())));
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    for d in ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", r"C:\Program Files\nodejs"] {
        out.push(Path::new(d).join(node_exe()));
    }
    // Homebrew's versioned kegs (node@22, node@24 ...).
    for opt in ["/opt/homebrew/opt", "/usr/local/opt"] {
        for dir in subdirs(Path::new(opt)) {
            if dir.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("node")) {
                out.push(dir.join("bin").join(node_exe()));
            }
        }
    }
    if let Some(h) = home {
        out.push(h.join(".volta/bin").join(node_exe()));
        out.push(h.join(".local/bin").join(node_exe()));
        out.push(h.join("n/bin").join(node_exe()));
        let managed = [
            h.join(".nvm/versions/node"),                       // nvm: <v>/bin/node
            h.join(".local/share/fnm/node-versions"),           // fnm: <v>/installation/bin/node
            h.join("Library/Application Support/fnm/node-versions"),
            h.join(".asdf/installs/nodejs"),                    // asdf: <v>/bin/node
            h.join(".local/share/mise/installs/node"),          // mise: <v>/bin/node
            h.join(".volta/tools/image/node"),                  // volta: <v>/bin/node
        ];
        for root in managed {
            for v in subdirs(&root) {
                out.push(v.join("bin").join(node_exe()));
                out.push(v.join("installation/bin").join(node_exe()));
            }
        }
    }
    out
}

fn subdirs(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir)
        .map(|rd| rd.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.is_dir()).collect())
        .unwrap_or_default()
}

/// "v22.11.0" -> (22, 11, 0)
pub fn parse_version(s: &str) -> Option<(u32, u32, u32)> {
    let mut it = s.trim().trim_start_matches('v').split('.').map(|p| p.parse::<u32>().ok());
    Some((it.next()??, it.next().flatten().unwrap_or(0), it.next().flatten().unwrap_or(0)))
}

fn version_of(node: &Path) -> Option<(u32, u32, u32)> {
    let out = Command::new(node)
        .arg("--version")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    parse_version(&String::from_utf8_lossy(&out.stdout))
}

/// The newest Node >= 22 found, or None.
pub fn find_node() -> Option<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    let mut best: Option<((u32, u32, u32), PathBuf)> = None;
    for c in candidates() {
        if !c.is_file() {
            continue;
        }
        let real = std::fs::canonicalize(&c).unwrap_or_else(|_| c.clone());
        if !seen.insert(real) {
            continue;
        }
        if let Some(v) = version_of(&c) {
            if v.0 >= MIN_NODE_MAJOR && best.as_ref().is_none_or(|(b, _)| v > *b) {
                best = Some((v, c));
            }
        }
    }
    best.map(|(_, p)| p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_node_versions() {
        assert_eq!(parse_version("v22.11.0\n"), Some((22, 11, 0)));
        assert_eq!(parse_version("v9.1.0"), Some((9, 1, 0)));
        assert!(parse_version("v9.1.0") < parse_version("v22.0.0"));
        assert_eq!(parse_version("nope"), None);
    }
}
