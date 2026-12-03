import { defineConfig } from "@playwright/test";

// Launches the real Electron app (dev mode: backend/venv + frontend/out). On Linux CI, run under xvfb-run.
export default defineConfig({
  testDir: "./tests-electron",
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
});
