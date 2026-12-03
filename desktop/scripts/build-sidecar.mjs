import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const rootDir = path.resolve(desktopDir, "..");
const backendDir = path.join(rootDir, "backend");
const sidecarDir = path.join(desktopDir, "sidecar");
const resourcesApiDir = path.join(desktopDir, "resources-api");
const srcApiDir = path.join(rootDir, "api");
const isWin = process.platform === "win32";

const pythonBin = isWin
  ? path.join(backendDir, "venv", "Scripts", "python.exe")
  : path.join(backendDir, "venv", "bin", "python");

if (!fs.existsSync(pythonBin)) {
  throw new Error(`Python venv not found at ${pythonBin}`);
}

fs.mkdirSync(sidecarDir, { recursive: true });
fs.rmSync(resourcesApiDir, { recursive: true, force: true });
fs.mkdirSync(resourcesApiDir, { recursive: true });

if (fs.existsSync(srcApiDir)) {
  for (const file of fs.readdirSync(srcApiDir)) {
    if (file.endsWith(".json")) {
      fs.copyFileSync(path.join(srcApiDir, file), path.join(resourcesApiDir, file));
    }
  }
} else {
  fs.writeFileSync(
    path.join(resourcesApiDir, "README.txt"),
    "Optional. Each user normally adds their own Google OAuth client in the app's setup screen.\n"
  );
}

const args = [
  "-m",
  "PyInstaller",
  "--noconfirm",
  "--clean",
  "--onefile",
  "--name",
  "college-os-backend",
  "--distpath",
  sidecarDir,
  "--workpath",
  path.join(backendDir, "build"),
  "--specpath",
  path.join(backendDir, "build"),
  "--paths",
  backendDir,
  "--collect-submodules",
  "uvicorn",
  "--collect-submodules",
  "fastapi",
  "--collect-submodules",
  "starlette",
  "--collect-submodules",
  "pydantic",
  "--collect-submodules",
  "sqlalchemy",
  "--collect-submodules",
  "googleapiclient",
  "--collect-all",
  "googleapiclient",
  "--collect-submodules",
  "google_auth_oauthlib",
  "--hidden-import",
  "sqlite3",
  "--hidden-import",
  "routers",
  "--hidden-import",
  "routers.auth",
  "--hidden-import",
  "routers.classroom",
  "--hidden-import",
  "routers.dashboard",
  "--hidden-import",
  "routers.events",
  "--hidden-import",
  "routers.gmail",
  "--hidden-import",
  "routers.hobbies",
  "--hidden-import",
  "routers.music",
  "--hidden-import",
  "routers.reminders",
  "--hidden-import",
  "services",
  "--hidden-import",
  "services.google_auth",
  "--hidden-import",
  "services.google_sync",
  "--hidden-import",
  "services.ytm_session",
  "--hidden-import",
  "services.ytmusic",
  "--hidden-import",
  "services.oauth_client",
  "--hidden-import",
  "services.secure_store",
  "--hidden-import",
  "routers.setup",
  "--hidden-import",
  "routers.settings",
  "--hidden-import",
  "security",
  "--collect-submodules",
  "cryptography",
  path.join(backendDir, "desktop_entry.py"),
];

console.log(`Building PyInstaller sidecar for ${process.platform}...`);
execFileSync(pythonBin, args, { stdio: "inherit", cwd: backendDir });
console.log(`Sidecar built in ${sidecarDir}`);
