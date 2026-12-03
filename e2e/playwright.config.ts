import { defineConfig } from "@playwright/test";
import os from "os";
import path from "path";

// End-to-end: the real backend serving the real static frontend export, in a real browser.
// Prereqs: backend/venv with requirements installed, and `DESKTOP_EXPORT=1 npm run build` in frontend/.
export const PORT = 8765;
export const TOKEN = "e2e0123456789abcdef0123456789abcdef";
const root = path.resolve(__dirname, "..");
const dataDir = path.join(os.tmpdir(), `college-os-e2e-${Date.now()}`);
const python = path.join(root, "backend", "venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `"${python}" "${path.join(root, "backend", "desktop_entry.py")}"`,
    url: `http://127.0.0.1:${PORT}/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      COLLEGE_OS_PORT: String(PORT),
      COLLEGE_OS_HOST: "127.0.0.1",
      COLLEGE_OS_DATA_DIR: dataDir,
      COLLEGE_OS_API_TOKEN: TOKEN,
      COLLEGE_OS_FRONTEND_DIR: path.join(root, "frontend", "out"),
      COLLEGE_OS_DEMO_DATA: "1",
      COLLEGE_OS_STORE_KEY: "e2e-store-key",
    },
  },
});
