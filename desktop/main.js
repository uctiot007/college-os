const { app, BrowserWindow, Menu, shell, dialog, ipcMain, safeStorage, session } = require("electron");
const { spawn, execSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");
const { Shield } = require("./lib/shield");
const { signInToYouTubeMusic } = require("./lib/ytmLogin");
const { ClassroomHost } = require("./lib/classroom");

const classroom = new ClassroomHost();

// Every renderer runs in Chromium's OS-level sandbox.
app.enableSandbox();

if (!app.requestSingleInstanceLock()) {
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
        else setTimeout(check, 250);
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) reject(new Error("Timed out waiting for the college-os backend to start"));
        else setTimeout(check, 250);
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
  const sidecarExe = isPackaged
    ? path.join(resourcesBase, "sidecar", sidecarName)
    : path.join(__dirname, "sidecar", sidecarName);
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
  backendPort = await findFreePort();
  const paths = resolvePaths();
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });

  const env = {
    ...process.env,
    COLLEGE_OS_HOST: "127.0.0.1",
    COLLEGE_OS_PORT: String(backendPort),
    COLLEGE_OS_DATA_DIR: userDataDir,
    COLLEGE_OS_API_DIR: paths.apiDir,
    COLLEGE_OS_FRONTEND_DIR: paths.frontendDir,
    COLLEGE_OS_API_TOKEN: API_TOKEN,
  };
  const storeKey = await getStoreKey();
  if (storeKey) env.COLLEGE_OS_STORE_KEY = storeKey;

  const opts = { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true };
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

function backendRequest(method, urlPath, payload) {
  return new Promise((resolve, reject) => {
    const data = payload ? Buffer.from(JSON.stringify(payload)) : null;
    const req = http.request(
      {
        host: "127.0.0.1",
        port: backendPort,
        path: urlPath,
        method,
        headers: {
          "X-College-OS-Token": API_TOKEN,
          ...(data ? { "Content-Type": "application/json", "Content-Length": data.length } : {}),
        },
        timeout: 30000,
      },
      (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          let body = null;
          try {
            body = JSON.parse(raw);
          } catch {
            body = raw;
          }
          resolve({ status: res.statusCode, body });
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("backend timeout")));
    if (data) req.write(data);
    req.end();
  });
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
  ipcMain.handle("cos:ytm-sign-in", async (event) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    const cookie = await signInToYouTubeMusic(mainWindow);
    if (!cookie) return { ok: false, cancelled: true, message: "Sign-in window closed." };
    // Hand the cookie straight to the local backend; it never goes through the renderer.
    const res = await backendRequest("POST", "/api/music/auth/cookie", { cookie });
    if (res.status === 200) return { ok: true, status: res.body };
    return { ok: false, message: (res.body && res.body.detail) || "YouTube Music sign-in failed." };
  });
  ipcMain.handle("cos:classroom-show", (event, bounds) => {
    if (!isTrustedSender(event) || !mainWindow) throw new Error("untrusted sender");
    if (!bounds || [bounds.x, bounds.y, bounds.width, bounds.height].some((n) => typeof n !== "number" || !Number.isFinite(n))) return null;
    return classroom.show(mainWindow, bounds);
  });
  ipcMain.handle("cos:classroom-hide", (event) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    classroom.hide();
  });
  ipcMain.handle("cos:classroom-nav", (event, cmd) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    classroom.nav(String(cmd));
  });
  ipcMain.handle("cos:classroom-load", (event, url) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    classroom.load(String(url));
  });
  ipcMain.handle("cos:classroom-sign-out", async (event) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    await classroom.signOut();
  });
  ipcMain.handle("cos:classroom-state", (event) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    return classroom.state();
  });
  ipcMain.handle("cos:open-external", (event, url) => {
    if (!isTrustedSender(event)) throw new Error("untrusted sender");
    if (typeof url === "string" && /^https:\/\//i.test(url)) shell.openExternal(url);
  });
}

function hardenSession(ses) {
  // Deny camera, mic, geolocation, notifications etc. Fullscreen is allowed for the video player.
  const allowed = new Set(["fullscreen", "clipboard-sanitized-write"]);
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(allowed.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
}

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

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  // Popups: only https links, and they open in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // The app window may never navigate away from the local app.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(appOrigin())) {
      event.preventDefault();
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());

  // A reload of the app page drops the slot that positioned the Classroom view.
  mainWindow.webContents.on("did-start-navigation", (_e, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) classroom.hide();
  });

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
  setupMenu();
  registerIpc();
  hardenSession(session.defaultSession);

  shield = new Shield({ userDataDir: app.getPath("userData") });
  if (readPrefs().shieldEnabled !== false) {
    // Don't block start-up on downloading filter lists.
    shield.enable(session.defaultSession).catch((err) => console.warn("Shield failed:", err));
  }

  try {
    const port = await startBackend();
    createWindow(port);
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
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
});

app.on("before-quit", () => {
  app.isQuitting = true;
  stopBackend();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
