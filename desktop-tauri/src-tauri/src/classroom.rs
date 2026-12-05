//! "Full Classroom": open classroom.google.com in the user's own Chrome-family browser as an
//! app-style window (--app), falling back to the default browser. Port of desktop/lib/classroom.js.

use std::path::PathBuf;
use std::process::{Command, Stdio};

use serde::Serialize;
use url::Url;

pub const HOME_URL: &str = "https://classroom.google.com/";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct OpenPlan {
    pub mode: &'static str,
    pub browser: Option<String>,
    pub url: String,
}

/// A normalised classroom.google.com https URL, or None.
pub fn classroom_url(raw: &str) -> Option<String> {
    if raw.len() > 2048 {
        return None;
    }
    let u = Url::parse(raw).ok()?;
    let ok = u.scheme() == "https"
        && u.host_str() == Some("classroom.google.com")
        && u.username().is_empty()
        && u.password().is_none()
        && u.port().is_none();
    ok.then(|| u.to_string())
}

fn candidates() -> Vec<(&'static str, PathBuf)> {
    let mut out = Vec::new();
    #[cfg(target_os = "macos")]
    {
        let apps = [
            ("Google Chrome", "Google Chrome.app/Contents/MacOS/Google Chrome"),
            ("Microsoft Edge", "Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
            ("Brave", "Brave Browser.app/Contents/MacOS/Brave Browser"),
            ("Chromium", "Chromium.app/Contents/MacOS/Chromium"),
        ];
        let mut roots = vec![PathBuf::from("/Applications")];
        if let Some(home) = std::env::var_os("HOME") {
            roots.push(PathBuf::from(home).join("Applications"));
        }
        for (name, rel) in apps {
            for r in &roots {
                out.push((name, r.join(rel)));
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        let roots: Vec<PathBuf> = ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"]
            .iter()
            .filter_map(|k| std::env::var_os(k).map(PathBuf::from))
            .collect();
        let rels = [
            ("Google Chrome", r"Google\Chrome\Application\chrome.exe"),
            ("Microsoft Edge", r"Microsoft\Edge\Application\msedge.exe"),
            ("Brave", r"BraveSoftware\Brave-Browser\Application\brave.exe"),
        ];
        for (name, rel) in rels {
            for r in &roots {
                out.push((name, r.join(rel)));
            }
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for (name, p) in [
            ("Google Chrome", "/usr/bin/google-chrome"),
            ("Chromium", "/usr/bin/chromium"),
            ("Chromium", "/usr/bin/chromium-browser"),
            ("Microsoft Edge", "/usr/bin/microsoft-edge"),
            ("Brave", "/usr/bin/brave-browser"),
        ] {
            out.push((name, PathBuf::from(p)));
        }
    }
    out
}

fn find_app_browser() -> Option<(&'static str, PathBuf)> {
    candidates().into_iter().find(|(_, p)| p.exists())
}

/// Opens Classroom and says how. `open_default` opens a URL in the default browser.
pub fn open(requested: Option<&str>, open_default: impl Fn(&str)) -> OpenPlan {
    let url = requested.and_then(classroom_url).unwrap_or_else(|| HOME_URL.to_string());
    let browser = find_app_browser();
    let dry_run = std::env::var("COLLEGE_OS_CLASSROOM_DRYRUN").as_deref() == Ok("1");
    if let Some((name, path)) = browser {
        let plan = OpenPlan { mode: "app", browser: Some(name.to_string()), url: url.clone() };
        if dry_run {
            return plan;
        }
        let spawned = Command::new(&path)
            .arg(format!("--app={url}"))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        if spawned.is_ok() {
            return plan;
        }
    } else if dry_run {
        return OpenPlan { mode: "browser", browser: None, url };
    }
    open_default(&url);
    OpenPlan { mode: "browser", browser: None, url }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_classroom_https_urls() {
        assert_eq!(
            classroom_url("https://classroom.google.com/c/abc").as_deref(),
            Some("https://classroom.google.com/c/abc")
        );
        assert!(classroom_url("http://classroom.google.com/").is_none());
        assert!(classroom_url("https://evil.com/").is_none());
        assert!(classroom_url("https://a@classroom.google.com/").is_none());
        assert!(classroom_url("https://classroom.google.com:444/").is_none());
        assert!(classroom_url("https://classroom.google.com.evil.com/").is_none());
    }
}
