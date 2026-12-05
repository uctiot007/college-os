// Cross-platform frontend export (the old `DESKTOP_EXPORT=1 npm run build` failed on Windows cmd).
import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "frontend");
execSync("npm run build", { cwd: frontendDir, stdio: "inherit", env: { ...process.env, DESKTOP_EXPORT: "1" } });
