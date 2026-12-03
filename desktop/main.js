const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const { spawn, execSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

let mainWindow = null;
let backendProc = null;
let backendPort = null;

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

function waitForHealth(port, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
        } else if (Date.now() - start > timeoutMs) {
          reject(new Error(`Backend health check returned ${res.statusCode}`));
        } else {
          setTimeout(check, 250);
        }
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error("Timed out waiting for college-os backend to start"));
        } else {
          setTimeout(check, 250);
        }
      });
      req.end();
    };
    check();
  });
}

function resolvePaths() {
  const isPackaged = app.isPackaged;
  const resourcesBase = isPackaged
    ? process.resourcesPath
    : path.resolve(__dirname, "..");

  const sidecarName =
    process.platform === "win32" ? "college-os-backend.exe" : "college-os-backend";

  const sidecarExe = isPackaged
    ? path.join(resourcesBase, "sidecar", sidecarName)
    : path.join(__dirname, "sidecar", sidecarName);

  const frontendDir = isPackaged
    ? path.join(resourcesBase, "frontend")
    : path.join(resourcesBase, "frontend", "out");

  const apiDir = isPackaged
    ? path.join(resourcesBase, "api")
    : path.join(resourcesBase, "api");

  const devPython =
    process.platform === "win32"
      ? path.join(resourcesBase, "backend", "venv", "Scripts", "python.exe")
      : path.join(resourcesBase, "backend", "venv", "bin", "python");

  const devEntry = path.join(resourcesBase, "backend", "desktop_entry.py");

  return { isPackaged, sidecarExe, frontendDir, apiDir, devPython, devEntry };
}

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
  };

  if (fs.existsSync(paths.sidecarExe)) {
    backendProc = spawn(paths.sidecarExe, [], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  } else if (!paths.isPackaged && fs.existsSync(paths.devPython)) {
    backendProc = spawn(paths.devPython, [paths.devEntry], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  } else {
    throw new Error(`Missing backend sidecar binary at ${paths.sidecarExe}`);
  }

  let stderrTail = "";
  backendProc.stderr?.on("data", (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-2000);
  });

  backendProc.on("exit", (code) => {
    if (code !== null && code !== 0 && !app.isQuitting) {
      console.error("Backend exited unexpectedly:", code, stderrTail);
    }
  });

  await waitForHealth(backendPort);
  return backendPort;
}

function stopBackend() {
  if (!backendProc || backendProc.killed) return;
  try {
    if (process.platform === "win32") {
      execSync(`taskkill /pid ${backendProc.pid} /T /F`, { stdio: "ignore" });
    } else {
      backendProc.kill("SIGTERM");
    }
  } catch {
    // ignore cleanup error
  }
  backendProc = null;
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
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  // Open external links (Classroom, YouTube Music, Google Cloud Console) in system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://127.0.0.1")) {
      return { action: "allow" };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function setupMenu() {
  const template = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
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

app.whenReady().then(async () => {
  setupMenu();
  try {
    const port = await startBackend();
    createWindow(port);
  } catch (err) {
    dialog.showErrorBox(
      "college-os failed to start",
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && backendPort) {
      createWindow(backendPort);
    }
  });
});

app.on("before-quit", () => {
  app.isQuitting = true;
  stopBackend();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
