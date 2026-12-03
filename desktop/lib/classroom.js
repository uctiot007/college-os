// "Full Classroom": open classroom.google.com in the user's own Chrome-family browser as an
// app-style window (--app), falling back to the default browser. The user's normal browser is
// where Google sign-in is allowed, so every Classroom feature works and nothing is embedded.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const HOME_URL = "https://classroom.google.com/";

function isClassroomUrl(url) {
  try {
    const u = new URL(url);
    return (
      typeof url === "string" &&
      url.length <= 2048 &&
      u.protocol === "https:" &&
      u.hostname === "classroom.google.com" &&
      !u.username &&
      !u.password &&
      !u.port
    );
  } catch {
    return false;
  }
}

function candidates(platform = process.platform, env = process.env) {
  if (platform === "darwin") {
    const apps = [
      ["Google Chrome", "Google Chrome.app/Contents/MacOS/Google Chrome"],
      ["Microsoft Edge", "Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
      ["Brave", "Brave Browser.app/Contents/MacOS/Brave Browser"],
      ["Chromium", "Chromium.app/Contents/MacOS/Chromium"],
    ];
    const roots = ["/Applications", path.join(env.HOME || os.homedir(), "Applications")];
    return apps.flatMap(([name, rel]) => roots.map((r) => ({ name, path: path.join(r, rel) })));
  }
  if (platform === "win32") {
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean);
    const rels = [
      ["Google Chrome", "Google\\Chrome\\Application\\chrome.exe"],
      ["Microsoft Edge", "Microsoft\\Edge\\Application\\msedge.exe"],
      ["Brave", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"],
    ];
    return rels.flatMap(([name, rel]) => roots.map((r) => ({ name, path: path.win32.join(r, rel) })));
  }
  return [
    ["Google Chrome", "/usr/bin/google-chrome"],
    ["Chromium", "/usr/bin/chromium"],
    ["Chromium", "/usr/bin/chromium-browser"],
    ["Microsoft Edge", "/usr/bin/microsoft-edge"],
    ["Brave", "/usr/bin/brave-browser"],
  ].map(([name, p]) => ({ name, path: p }));
}

function findAppBrowser(platform = process.platform, env = process.env, exists = fs.existsSync) {
  return candidates(platform, env).find((c) => exists(c.path)) || null;
}

/**
 * Open Classroom. Returns { mode: "app" | "browser", browser, url } so the UI can say what happened.
 * COLLEGE_OS_CLASSROOM_DRYRUN=1 returns the plan without launching anything (tests).
 */
function openClassroom(requested, { shell = require("electron").shell } = {}) {
  // Normalised form only, so nothing odd in the string reaches the browser's command line.
  const url = requested && isClassroomUrl(requested) ? new URL(requested).href : HOME_URL;
  const browser = findAppBrowser();
  const plan = browser ? { mode: "app", browser: browser.name, url } : { mode: "browser", browser: null, url };
  if (process.env.COLLEGE_OS_CLASSROOM_DRYRUN === "1") return plan;
  if (browser) {
    try {
      const child = spawn(browser.path, [`--app=${url}`], { detached: true, stdio: "ignore", shell: false, windowsHide: false });
      child.on("error", () => shell.openExternal(url));
      child.unref();
      return plan;
    } catch {
      // fall through to the default browser
    }
  }
  shell.openExternal(url);
  return { mode: "browser", browser: null, url };
}

module.exports = { openClassroom, findAppBrowser, isClassroomUrl, candidates, HOME_URL };
