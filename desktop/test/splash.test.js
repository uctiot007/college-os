const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

// On macOS a drag region on the splash outlived the page and made the whole app window a drag
// handle, so no click or scroll reached the app. The splash must never declare one.
test("splash screen declares no window drag region", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  const splash = src.slice(src.indexOf("const SPLASH"), src.indexOf("function createWindow"));
  assert.ok(splash.length > 50, "splash definition found");
  assert.doesNotMatch(splash, /app-region\s*:\s*drag/);
});
