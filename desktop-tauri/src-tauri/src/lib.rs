//! college-os desktop shell on Tauri. Mirrors desktop/main.js (Electron):
//! - opens a window at once on a bundled splash page, starts the Python backend beside it, then
//!   loads the app from http://127.0.0.1:<port>/ when /health answers;
//! - hands the page a per-launch API token through a small IPC bridge (bridge.js);
//! - keeps the window on the local app and sends other links to the user's browser;
//! - stops the backend when the app quits.

mod backend;
mod classroom;
mod runtimes;

use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use tauri::ipc::CapabilityBuilder;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

struct Shell {
    api_token: String,
    port: OnceLock<u16>,
    backend: Mutex<Option<backend::Backend>>,
    quitting: std::sync::atomic::AtomicBool,
    external_opened: Mutex<Vec<String>>,
}

impl Shell {
    fn is_app_url(&self, url: &Url) -> bool {
        match self.port.get() {
            Some(p) => {
                url.scheme() == "http" && url.host_str() == Some("127.0.0.1") && url.port() == Some(*p)
            }
            None => false,
        }
    }
}

fn platform_name() -> &'static str {
    // The same names Node's process.platform uses, which the frontend already checks.
    match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    }
}

/// A normalised https URL without embedded credentials, or None.
fn safe_https_url(raw: &str) -> Option<String> {
    if raw.len() > 4096 {
        return None;
    }
    let u = Url::parse(raw).ok()?;
    (u.scheme() == "https" && u.username().is_empty() && u.password().is_none()).then(|| u.to_string())
}

fn open_in_browser(app: &AppHandle, url: &str) {
    let shell = app.state::<Shell>();
    if std::env::var("COLLEGE_OS_EXTERNAL_DRYRUN").as_deref() == Ok("1") {
        shell.external_opened.lock().unwrap().push(url.to_string());
        return;
    }
    if let Err(e) = app.opener().open_url(url, None::<&str>) {
        eprintln!("could not open {url}: {e}");
    }
}

/// Commands only answer the app page itself, never the splash or an embedded frame.
fn ensure_trusted(shell: &Shell, webview: &tauri::Webview) -> Result<(), String> {
    match webview.url() {
        Ok(u) if shell.is_app_url(&u) => Ok(()),
        _ => Err("untrusted sender".into()),
    }
}

#[tauri::command]
fn get_api_token(webview: tauri::Webview, shell: tauri::State<'_, Shell>) -> Result<String, String> {
    ensure_trusted(&shell, &webview)?;
    Ok(shell.api_token.clone())
}

#[tauri::command]
fn open_external(app: AppHandle, webview: tauri::Webview, url: String) -> Result<(), String> {
    ensure_trusted(&app.state::<Shell>(), &webview)?;
    if let Some(safe) = safe_https_url(&url) {
        open_in_browser(&app, &safe);
    }
    Ok(())
}

#[tauri::command]
fn classroom_open(app: AppHandle, webview: tauri::Webview, url: Option<String>) -> Result<classroom::OpenPlan, String> {
    ensure_trusted(&app.state::<Shell>(), &webview)?;
    Ok(classroom::open(url.as_deref(), |u| open_in_browser(&app, u)))
}

/// Key the backend uses to encrypt OAuth tokens at rest, kept in the OS keychain (macOS
/// Keychain / Windows Credential Manager). None means the backend falls back to a 0600 key file,
/// which is also what happens on Linux.
fn store_key() -> Option<String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        use base64::Engine;
        use rand::RngCore;
        let entry = keyring::Entry::new("college-os", "token-store-key").ok()?;
        match entry.get_password() {
            Ok(k) => return Some(k),
            Err(keyring::Error::NoEntry) => {}
            Err(e) => {
                eprintln!("Could not use OS keychain for token encryption: {e}");
                return None;
            }
        }
        let mut raw = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut raw);
        // Fernet key format: url-safe base64 of 32 bytes.
        let key = base64::engine::general_purpose::URL_SAFE.encode(raw);
        match entry.set_password(&key) {
            Ok(()) => Some(key),
            Err(e) => {
                eprintln!("Could not save the token key in the OS keychain: {e}");
                None
            }
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    None
}

fn bridge_script() -> String {
    include_str!("bridge.js").replace("__COS_PLATFORM__", &format!("\"{}\"", platform_name()))
}

fn create_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let nav_app = app.clone();
    let popup_app = app.clone();
    #[allow(unused_mut)]
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("college-os")
        .inner_size(1440.0, 900.0)
        .min_inner_size(1024.0, 700.0)
        .background_color(tauri::window::Color(0x14, 0x16, 0x17, 0xff))
        .initialization_script(bridge_script())
        // The window may never navigate away from the local app. On macOS this hook also sees
        // iframe navigations, so the YouTube player's frames are let through; the backend's CSP
        // (frame-src) already limits which frames the page can have.
        .on_navigation(move |url| {
            let shell = nav_app.state::<Shell>();
            if shell.is_app_url(url) || is_local_or_inert(url) || is_player_frame(url) {
                return true;
            }
            false
        })
        // window.open / target=_blank that the bridge didn't already catch: system browser.
        .on_new_window(move |url, _features| {
            if let Some(safe) = safe_https_url(url.as_str()) {
                open_in_browser(&popup_app, &safe);
            }
            NewWindowResponse::Deny
        });
    #[cfg(target_os = "macos")]
    {
        // Hidden title bar with the traffic lights inset, like Electron's "hiddenInset". The page
        // marks its empty top strip with data-tauri-drag-region to move the window.
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(16.0, 18.0));
    }
    builder.build()
}

fn is_local_or_inert(url: &Url) -> bool {
    matches!(url.scheme(), "tauri" | "about" | "blob" | "data")
        || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"))
}

fn is_player_frame(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let host = url.host_str().unwrap_or("");
    ["youtube.com", "youtube-nocookie.com", "google.com", "googlevideo.com", "ytimg.com"]
        .iter()
        .any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

fn fail(app: &AppHandle, title: &str, msg: &str) {
    app.dialog().message(msg).title(title).kind(MessageDialogKind::Error).blocking_show();
}

/// Runs off the main thread: start the backend, then load the app in the window.
fn boot(app: AppHandle) {
    let result = (|| -> Result<u16, String> {
        let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
        let paths = backend::resolve_paths(app.path().resource_dir().ok());
        // Looking for Node runs beside the port and keychain lookups.
        let node = std::thread::spawn(runtimes::find_node);
        let port = backend::free_port().map_err(|e| e.to_string())?;
        let store_key = store_key();
        let node = node.join().ok().flatten();
        let shell = app.state::<Shell>();
        let mut be = backend::start(backend::StartOptions {
            port,
            data_dir: &data_dir,
            paths: &paths,
            api_token: &shell.api_token,
            store_key,
            node: node.as_deref(),
        })?;
        let healthy = be.wait_healthy(port, Duration::from_secs(30));
        *shell.backend.lock().unwrap() = Some(be);
        healthy?;
        let _ = shell.port.set(port);
        // Only now does the app page's exact origin get IPC access, and only to these commands
        // (plus window dragging for the title strip).
        app.add_capability(
            CapabilityBuilder::new("app-page")
                .remote(format!("http://127.0.0.1:{port}/*"))
                .window("main")
                .permission("allow-get-api-token")
                .permission("allow-open-external")
                .permission("allow-classroom-open")
                .permission("core:window:allow-start-dragging")
                .permission("core:window:allow-internal-toggle-maximize"),
        )
        .map_err(|e| e.to_string())?;
        Ok(port)
    })();

    match result {
        Ok(port) => {
            let url: Url = format!("http://127.0.0.1:{port}/").parse().unwrap();
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.navigate(url);
            }
            watch_backend(app);
        }
        Err(e) => {
            fail(&app, "college-os failed to start", &e);
            app.exit(1);
        }
    }
}

/// Tells the user if the backend dies while the app is open.
fn watch_backend(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(500));
        let shell = app.state::<Shell>();
        if shell.quitting.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        let exited = {
            let mut guard = shell.backend.lock().unwrap();
            match guard.as_mut() {
                Some(be) => be.exited().map(|code| (code, be.stderr_tail())),
                None => return,
            }
        };
        if let Some((code, tail)) = exited {
            if shell.quitting.load(std::sync::atomic::Ordering::SeqCst) {
                return;
            }
            let code = code.map(|c| c.to_string()).unwrap_or_else(|| "signal".into());
            let tail: String = tail.chars().rev().take(600).collect::<Vec<_>>().into_iter().rev().collect();
            fail(
                &app,
                "college-os backend stopped",
                &format!("The local backend exited (code {code}). Restart the app.\n\n{tail}"),
            );
            return;
        }
    });
}

fn stop_backend(app: &AppHandle) {
    let shell = app.state::<Shell>();
    shell.quitting.store(true, std::sync::atomic::Ordering::SeqCst);
    let taken = shell.backend.lock().unwrap().take();
    if let Some(mut be) = taken {
        be.stop();
    }
}

fn new_token() -> String {
    use rand::RngCore;
    let mut raw = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut raw);
    hex::encode(raw)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // A second copy just focuses the first one and exits.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Shell {
            api_token: new_token(),
            port: OnceLock::new(),
            backend: Mutex::new(None),
            quitting: Default::default(),
            external_opened: Mutex::new(Vec::new()),
        })
        .invoke_handler(tauri::generate_handler![get_api_token, open_external, classroom_open])
        .setup(|app| {
            // Window first (splash), backend at the same time.
            create_window(app.handle())?;
            let handle = app.handle().clone();
            std::thread::spawn(move || boot(handle));
            Ok(())
        })
        .on_window_event(|window, event| {
            // macOS: closing the window keeps the app (and backend) running, as in Electron;
            // clicking the Dock icon brings it back. Cmd+Q quits.
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (window, event);
        })
        .build(tauri::generate_context!())
        .expect("error while building college-os");

    app.run(|app, event| match event {
        RunEvent::Exit => stop_backend(app),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn https_only_without_credentials() {
        assert!(safe_https_url("https://example.com/x").is_some());
        assert!(safe_https_url("http://example.com/").is_none());
        assert!(safe_https_url("https://u:p@example.com/").is_none());
        assert!(safe_https_url("javascript:alert(1)").is_none());
    }

    #[test]
    fn player_frames_only() {
        assert!(is_player_frame(&"https://www.youtube-nocookie.com/embed/x".parse().unwrap()));
        assert!(!is_player_frame(&"https://evil-youtube.com/".parse().unwrap()));
        assert!(!is_player_frame(&"http://www.youtube.com/".parse().unwrap()));
    }
}
