const { app, BrowserWindow, Menu, shell, dialog, ipcMain, safeStorage, session } = require("electron");
const { spawn, execSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");
const { Shield } = require("./lib/shield");
const { openClassroom } = require("./lib/classroom");

// Every renderer runs in Chromium's OS-level sandbox.
app.enableSandbox();

// A second copy just focuses the first one and exits before doing anything else.
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) {
  app.quit();
}

let mainWindow = null;
let backendProc = null;
let backendPort = null;
let shield = null;

// A fresh secret per launch. Only this app's window and its backend know it.
const API_TOKEN = crypto.randomBytes(32).toString("hex");

function appOrigin() {
  return `http://127.0.0.1:${backendPort}`;
}

function prefsPath() {
  return path.join(app.getPath("userData"), "desktop-prefs.json");
}

function readPrefs() {
  try {
    return JSON.parse(fs.readFileSync(prefsPath(), "utf-8"));
  } catch {
    return {};
  }
}

function writePrefs(next) {
  const merged = { ...readPrefs(), ...next };
  fs.writeFileSync(prefsPath(), JSON.stringify(merged, null, 2), { mode: 0o600 });
  return merged;
}

/**
 * Key used by the backend to encrypt OAuth tokens at rest. The key itself is stored
 * encrypted by the OS keychain (macOS Keychain / Windows DPAPI / libsecret) via safeStorage.
 * Returns null when no keychain is available; the backend then uses a 0600 key file.
 */
async function getStoreKey() {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
  const keyFile = path.join(app.getPath("userData"), "store-key.bin");
  try {
    if (fs.existsSync(keyFile)) {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(fs.readFileSync(keyFile));
      if (shouldReEncrypt) {
        fs.writeFileSync(keyFile, await safeStorage.encryptStringAsync(result), { mode: 0o600 });
      }
      return result;
    }
    const key = crypto.randomBytes(32).toString("base64");
    fs.writeFileSync(keyFile, await safeStorage.encryptStringAsync(key), { mode: 0o600 });
    return key;
  } catch (err) {
    console.error("Could not use OS keychain for token encryption:", err);
    return null;
  }
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function waitForHealth(port, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) resolve();
        else if (Date.now() - start > timeoutMs) reject(new Error(`Backend health check returned ${res.statusCode}`));
        else setTimeout(check, 40);
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) reject(new Error("Timed out waiting for the college-os backend to start"));
        else setTimeout(check, 40);
      });
      req.end();
    };
    check();
  });
}

function resolvePaths() {
  const isPackaged = app.isPackaged;
  const resourcesBase = isPackaged ? process.resourcesPath : path.resolve(__dirname, "..");
  const sidecarName = process.platform === "win32" ? "college-os-backend.exe" : "college-os-backend";
  // PyInstaller folder build: sidecar/college-os-backend/<executable>
  const sidecarExe = isPackaged
    ? path.join(resourcesBase, "sidecar", "college-os-backend", sidecarName)
    : path.join(__dirname, "sidecar", "college-os-backend", sidecarName);
  const frontendDir = isPackaged ? path.join(resourcesBase, "frontend") : path.join(resourcesBase, "frontend", "out");
  const apiDir = path.join(resourcesBase, "api");
  const devPython =
    process.platform === "win32"
      ? path.join(resourcesBase, "backend", "venv", "Scripts", "python.exe")
      : path.join(resourcesBase, "backend", "venv", "bin", "python");
  const devEntry = path.join(resourcesBase, "backend", "desktop_entry.py");
  return { isPackaged, sidecarExe, frontendDir, apiDir, devPython, devEntry };
}

let lastBackendError = "";

async function startBackend() {
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });
  // Port and keychain lookups run side by side.
  const [port, storeKey] = await Promise.all([findFreePort(), getStoreKey()]);
  backendPort = port;
  const paths = resolvePaths();

  const env = {
    ...process.env,
    COLLEGE_OS_HOST: "127.0.0.1",
    COLLEGE_OS_PORT: String(backendPort),
    COLLEGE_OS_DATA_DIR: userDataDir,
    COLLEGE_OS_API_DIR: paths.apiDir,
    COLLEGE_OS_FRONTEND_DIR: paths.frontendDir,
    COLLEGE_OS_API_TOKEN: API_TOKEN,
    COLLEGE_OS_EXIT_WITH_PARENT: "1",
  };
  if (storeKey) env.COLLEGE_OS_STORE_KEY = storeKey;

  // stdin stays open for the backend's lifetime; if this app dies, the backend notices and exits.
  const opts = { env, stdio: ["pipe", "ignore", "pipe"], windowsHide: true };
  if (fs.existsSync(paths.sidecarExe)) {
    backendProc = spawn(paths.sidecarExe, [], opts);
  } else if (!paths.isPackaged && fs.existsSync(paths.devPython)) {
    backendProc = spawn(paths.devPython, [paths.devEntry], opts);
  } else {
    throw new Error(`Missing backend sidecar binary at ${paths.sidecarExe}`);
  }

  backendProc.stderr?.on("data", (chunk) => {
    lastBackendError = (lastBackendError + chunk.toString()).slice(-2000);
  });
  backendProc.on("exit", (code) => {
    if (code !== null && code !== 0 && !app.isQuitting) {
      console.error("Backend exited unexpectedly:", code, lastBackendError);
      if (mainWindow) {
        dialog.showErrorBox("college-os backend stopped", `The local backend exited (code ${code}). Restart the app.\n\n${lastBackendError.slice(-600)}`);
      }
    }
  });

  await waitForHealth(backendPort);
  return backendPort;
}

function stopBackend() {
  if (!backendProc || backendProc.killed) return;
  try {
    if (process.platform === "win32") execSync(`taskkill /pid ${backendProc.pid} /T /F`, { stdio: "ignore" });
    else backendProc.kill("SIGTERM");
  } catch {
    // ignore cleanup error
  }
  backendProc = null;
}

function isTrustedSender(event) {
  const url = event.senderFrame ? event.senderFrame.url : "";
  return backendPort !== null && (url === appOrigin() || url.startsWith(appOrigin() + "/"));
}

// Links handed to the user's browser. With COLLEGE_OS_EXTERNAL_DRYRUN=1 (tests) they are only
// recorded, so a test run never launches a real browser that outlives the app.
const externalOpened = [];
function openInBrowser(url) {
  if (process.env.COLLEGE_OS_EXTERNAL_DRYRUN === "1") {
    externalOpened.push(url);
    return;
  }
  shell.openExternal(url);
}

/** A normalised https URL without embedded credentials, or null. */
function safeHttpsUrl(url) {
  if (typeof url !== "string" || url.length > 4096) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

function registerIpc() {
  ipcMain.handle("cos:get-api-token", (event) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    return API_TOKEN;
  });
  ipcMain.handle("cos:shield-status", (event) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    return shield ? shield.status() : { enabled: false, mode: "off", blockedCount: 0, recent: [] };
  });
  ipcMain.handle("cos:shield-set", async (event, enabled) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    writePrefs({ shieldEnabled: Boolean(enabled) });
    if (!shield) return { enabled: false, mode: "off", blockedCount: 0, recent: [] };
    return enabled ? shield.enable(session.defaultSession) : shield.disable();
  });
  // Full Classroom opens in the user's own Chrome/Edge as an app window (or their default
  // browser), where their normal Google sign-in works. Only classroom.google.com URLs.
  ipcMain.handle("cos:classroom-open", (event, url) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    return openClassroom(typeof url === "string" ? url : undefined);
  });
  ipcMain.handle("cos:open-external", (event, url) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    const safe = safeHttpsUrl(url);
    if (safe) openInBrowser(safe);
  });
}

function hardenSession(ses) {
  // Deny camera, mic, geolocation, notifications etc. Fullscreen is allowed for the video player.
  const allowed = new Set(["fullscreen", "clipboard-sanitized-write"]);
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(allowed.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
}

// Shown the instant the app opens, while the local backend starts (well under a second).
// It must not declare a window drag region (-webkit-app-region: drag): on macOS Electron keeps the
// last page's drag regions after the app loads in the same window, which turned the whole window
// into a drag handle that swallowed every click and scroll ("Window move completed without beginning").
const SPLASH = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>html,body{margin:0;height:100%;background:#141617;color:#e8e6e1;font:12px ui-monospace,Menlo,Consolas,monospace}
body{display:flex;align-items:center;justify-content:center;letter-spacing:.3em}
i{display:inline-block;width:6px;height:6px;margin-right:10px;border-radius:50%;background:#ff5a36;animation:p 1s ease-in-out infinite}
@keyframes p{50%{opacity:.25}}</style></head><body><i></i>COLLEGE-OS</body></html>`)}`;

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#141617",
    title: "college-os",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: process.platform === "darwin" ? { x: 16, y: 16 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  mainWindow.loadURL(port ? `http://127.0.0.1:${port}/` : SPLASH);

  // Popups: only https links, and they open in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const safe = safeHttpsUrl(url);
    if (safe) openInBrowser(safe);
    return { action: "deny" };
  });

  // The app window may never navigate away from the local app.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(appOrigin() + "/") && url !== appOrigin()) {
      event.preventDefault();
      const safe = safeHttpsUrl(url);
      if (safe) openInBrowser(safe);
    }
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function setupMenu() {
  const template = [
    ...(process.platform === "darwin"
      ? [{ label: app.name, submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] }]
      : []),
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        ...(app.isPackaged ? [] : [{ role: "forceReload" }, { role: "toggleDevTools" }]),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  if (!isPrimaryInstance) return;
  setupMenu();
  registerIpc();
  hardenSession(session.defaultSession);

  shield = new Shield({ userDataDir: app.getPath("userData") });
  if (readPrefs().shieldEnabled !== false) {
    // Don't block start-up on downloading filter lists.
    shield.enable(session.defaultSession).catch((err) => console.warn("Shield failed:", err));
  }

  // Open the window straight away and start the backend at the same time.
  createWindow(null);
  try {
    const port = await startBackend();
    if (mainWindow) mainWindow.loadURL(`http://127.0.0.1:${port}/`);
    else createWindow(port);
  } catch (err) {
    dialog.showErrorBox("college-os failed to start", err instanceof Error ? err.message : String(err));
    app.quit();
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && backendPort) createWindow(backendPort);
  });
});

app.on("web-contents-created", (_event, contents) => {
  // Defence in depth for any frame or webview: no new windows, no navigation off-app.
  contents.setWindowOpenHandler(({ url }) => {
    const safe = safeHttpsUrl(url);
    if (safe) openInBrowser(safe);
    return { action: "deny" };
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

if (process.env.COLLEGE_OS_EXTERNAL_DRYRUN === "1") {
  // Read by the end-to-end test through app.evaluate.
  global.__collegeOsExternalOpened = externalOpened;
}

app.on("before-quit", () => {
  app.isQuitting = true;
  stopBackend();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
