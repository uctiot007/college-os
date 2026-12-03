const test = require("node:test");
const assert = require("node:assert");
const { findAppBrowser, isClassroomUrl } = require("../lib/classroom");

test("only classroom.google.com pages can be opened", () => {
  assert.equal(isClassroomUrl("https://classroom.google.com/c/123/a/456/details"), true);
  assert.equal(isClassroomUrl("http://classroom.google.com/"), false);
  assert.equal(isClassroomUrl("https://docs.google.com/x"), false);
  assert.equal(isClassroomUrl("https://classroom.google.com.evil.example/"), false);
  assert.equal(isClassroomUrl("javascript:alert(1)"), false);
});

test("prefers Chrome, then Edge, on macOS; none found means default browser", () => {
  const have = (paths) => (p) => paths.includes(p);
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const edge = "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";
  assert.equal(findAppBrowser("darwin", { HOME: "/Users/x" }, have([edge, chrome])).name, "Google Chrome");
  assert.equal(findAppBrowser("darwin", { HOME: "/Users/x" }, have([edge])).name, "Microsoft Edge");
  assert.equal(findAppBrowser("darwin", { HOME: "/Users/x" }, have([])), null);
});

test("finds Edge on Windows", () => {
  const env = { PROGRAMFILES: "C:\\Program Files", "PROGRAMFILES(X86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" };
  const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  assert.equal(findAppBrowser("win32", env, (p) => p === edge).name, "Microsoft Edge");
});
