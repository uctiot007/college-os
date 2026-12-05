//! Starts and stops the Python backend (the PyInstaller folder build in packaged apps, the dev
//! venv otherwise). Same contract as the Electron shell: env vars for port, data dir and token,
//! stdin kept open so the backend exits by itself if this app dies.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub struct Paths {
    pub packaged: bool,
    pub sidecar_exe: PathBuf,
    pub frontend_dir: PathBuf,
    pub api_dir: PathBuf,
    pub dev_python: PathBuf,
    pub dev_entry: PathBuf,
}

const SIDECAR_NAME: &str = if cfg!(windows) { "college-os-backend.exe" } else { "college-os-backend" };

/// `resource_dir` is where the bundle's resources live. When it holds the sidecar, this is a
/// packaged app; otherwise paths point into the repository checkout (dev runs).
pub fn resolve_paths(resource_dir: Option<PathBuf>) -> Paths {
    let bundled = resource_dir
        .map(|r| (r.join("sidecar").join("college-os-backend").join(SIDECAR_NAME), r))
        .filter(|(exe, _)| exe.exists());
    if let Some((sidecar_exe, res)) = bundled {
        return Paths {
            packaged: true,
            sidecar_exe,
            frontend_dir: res.join("frontend"),
            api_dir: res.join("api"),
            dev_python: PathBuf::new(),
            dev_entry: PathBuf::new(),
        };
    }
    // desktop-tauri/src-tauri -> repository root
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..");
    let root = root.canonicalize().unwrap_or(root);
    let dev_python = if cfg!(windows) {
        root.join("backend").join("venv").join("Scripts").join("python.exe")
    } else {
        root.join("backend").join("venv").join("bin").join("python")
    };
    Paths {
        packaged: false,
        // A sidecar built with `npm run build:sidecar` is used when present.
        sidecar_exe: root.join("desktop-tauri").join("sidecar").join("college-os-backend").join(SIDECAR_NAME),
        frontend_dir: root.join("frontend").join("out"),
        api_dir: root.join("api"),
        dev_python,
        dev_entry: root.join("backend").join("desktop_entry.py"),
    }
}

pub fn free_port() -> std::io::Result<u16> {
    let l = TcpListener::bind("127.0.0.1:0")?;
    Ok(l.local_addr()?.port())
}

fn health_ok(port: u16) -> Option<u16> {
    let addr = ([127, 0, 0, 1], port).into();
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    s.write_all(b"GET /health HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").ok()?;
    let mut buf = [0u8; 32];
    let n = s.read(&mut buf).ok()?;
    let line = std::str::from_utf8(&buf[..n]).ok()?;
    line.split_whitespace().nth(1)?.parse().ok()
}

pub struct Backend {
    child: Child,
    // Held open for the backend's lifetime; dropping it tells the backend to exit.
    stdin: Option<ChildStdin>,
    pub stderr_tail: Arc<Mutex<String>>,
}

pub struct StartOptions<'a> {
    pub port: u16,
    pub data_dir: &'a Path,
    pub paths: &'a Paths,
    pub api_token: &'a str,
    pub store_key: Option<String>,
    /// Node 22+ for yt-dlp, when one was found.
    pub node: Option<&'a Path>,
}

pub fn start(opts: StartOptions) -> Result<Backend, String> {
    let p = opts.paths;
    let mut cmd = if p.sidecar_exe.exists() {
        Command::new(&p.sidecar_exe)
    } else if !p.packaged && p.dev_python.exists() {
        let mut c = Command::new(&p.dev_python);
        c.arg(&p.dev_entry);
        c
    } else {
        return Err(format!(
            "Missing backend: no sidecar at {} and no Python venv at {}",
            p.sidecar_exe.display(),
            p.dev_python.display()
        ));
    };
    cmd.env("COLLEGE_OS_HOST", "127.0.0.1")
        .env("COLLEGE_OS_PORT", opts.port.to_string())
        .env("COLLEGE_OS_DATA_DIR", opts.data_dir)
        .env("COLLEGE_OS_API_DIR", &p.api_dir)
        .env("COLLEGE_OS_FRONTEND_DIR", &p.frontend_dir)
        .env("COLLEGE_OS_API_TOKEN", opts.api_token)
        .env("COLLEGE_OS_EXIT_WITH_PARENT", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    if let Some(node) = opts.node {
        // The backend's own search (ytstream.js_runtimes) takes this first, and the folder goes
        // on PATH for anything else that looks for node.
        cmd.env("COLLEGE_OS_JS_RUNTIME", format!("node:{}", node.display()));
        if let Some(dir) = node.parent() {
            let mut dirs = vec![dir.to_path_buf()];
            if let Some(path) = std::env::var_os("PATH") {
                dirs.extend(std::env::split_paths(&path));
            }
            if let Ok(joined) = std::env::join_paths(dirs) {
                cmd.env("PATH", joined);
            }
        }
    }
    if let Some(key) = opts.store_key {
        cmd.env("COLLEGE_OS_STORE_KEY", key);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().map_err(|e| format!("Could not start the backend: {e}"))?;
    let stdin = child.stdin.take();
    let stderr_tail = Arc::new(Mutex::new(String::new()));
    if let Some(mut err) = child.stderr.take() {
        let tail = stderr_tail.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            while let Ok(n) = err.read(&mut buf) {
                if n == 0 {
                    break;
                }
                let mut t = tail.lock().unwrap();
                t.push_str(&String::from_utf8_lossy(&buf[..n]));
                if t.len() > 2000 {
                    let cut = t.len() - 2000;
                    let cut = (cut..t.len()).find(|i| t.is_char_boundary(*i)).unwrap_or(t.len());
                    t.drain(..cut);
                }
            }
        });
    }
    Ok(Backend { child, stdin, stderr_tail })
}

impl Backend {
    /// Polls /health until it answers 200, the process exits, or the timeout passes.
    pub fn wait_healthy(&mut self, port: u16, timeout: Duration) -> Result<(), String> {
        let start = Instant::now();
        loop {
            match health_ok(port) {
                Some(200) => return Ok(()),
                Some(code) if start.elapsed() > timeout => {
                    return Err(format!("Backend health check returned {code}"))
                }
                _ => {}
            }
            if let Ok(Some(status)) = self.child.try_wait() {
                return Err(format!(
                    "The backend exited during start-up ({status}).\n\n{}",
                    self.stderr_tail()
                ));
            }
            if start.elapsed() > timeout {
                return Err("Timed out waiting for the college-os backend to start".into());
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    }

    /// Some(exit code) once the process has exited.
    pub fn exited(&mut self) -> Option<Option<i32>> {
        self.child.try_wait().ok().flatten().map(|s| s.code())
    }

    pub fn stderr_tail(&self) -> String {
        self.stderr_tail.lock().map(|t| t.clone()).unwrap_or_default()
    }

    pub fn stop(&mut self) {
        self.stdin.take();
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("taskkill")
                .args(["/pid", &self.child.id().to_string(), "/T", "/F"])
                .creation_flags(0x0800_0000)
                .status();
        }
        #[cfg(unix)]
        {
            // SIGTERM first so uvicorn shuts down cleanly, then make sure it is gone.
            let _ = Command::new("kill").args(["-TERM", &self.child.id().to_string()]).status();
            let deadline = Instant::now() + Duration::from_millis(1500);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = self.child.try_wait() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(30));
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
