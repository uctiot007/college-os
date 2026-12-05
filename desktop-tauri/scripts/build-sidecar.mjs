import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, ".."); // desktop-tauri/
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

const sitePackages = execFileSync(pythonBin, ["-c", "import googleapiclient, os; print(os.path.dirname(googleapiclient.__file__))"])
  .toString()
  .trim();
const discoveryDocs = ["classroom.v1.json", "gmail.v1.json"].map((f) =>
  path.join(sitePackages, "discovery_cache", "documents", f)
);
for (const doc of discoveryDocs) {
  if (!fs.existsSync(doc)) throw new Error(`Missing Google discovery document ${doc}`);
}
// Clear any older one-file build so it isn't shipped by mistake.
fs.rmSync(path.join(sidecarDir, isWin ? "college-os-backend.exe" : "college-os-backend"), { recursive: true, force: true });

const args = [
  "-m",
  "PyInstaller",
  "--noconfirm",
  "--clean",
  // A folder build starts instantly; a one-file build unpacks itself to a temp folder on
  // every launch, which costs seconds.
  "--onedir",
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
  // Only the two Google APIs the app calls. The full discovery cache is over 100 MB.
  ...discoveryDocs.flatMap((doc) => ["--add-data", `${doc}${path.delimiter}googleapiclient/discovery_cache/documents`]),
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
  "--hidden-import",
  "services.ytstream",
  // Direct audio for songs that block the embedded player. yt-dlp's own PyInstaller hook
  // brings in its extractors and the yt-dlp-ejs solver scripts.
  "--hidden-import",
  "yt_dlp",
  "--collect-data",
  "yt_dlp_ejs",
  "--collect-submodules",
  "cryptography",
  ...["tkinter", "IPython", "pytest", "lib2to3"].flatMap((m) => ["--exclude-module", m]),
  path.join(backendDir, "desktop_entry.py"),
];

console.log(`Building PyInstaller sidecar for ${process.platform}...`);
execFileSync(pythonBin, args, { stdio: "inherit", cwd: backendDir });
// PyInstaller's stock googleapiclient hook still copies every discovery document; keep only ours.
const docsDir = path.join(sidecarDir, "college-os-backend", "_internal", "googleapiclient", "discovery_cache", "documents");
if (fs.existsSync(docsDir)) {
  const keep = new Set(discoveryDocs.map((d) => path.basename(d)));
  for (const f of fs.readdirSync(docsDir)) if (!keep.has(f)) fs.rmSync(path.join(docsDir, f), { force: true });
}
console.log(`Sidecar built in ${sidecarDir}`);
