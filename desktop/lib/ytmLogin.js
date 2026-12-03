// YouTube Music sign-in window: a real Google sign-in page that
// continues to music.youtube.com, then the youtube.com cookies from that window become the
// music session. It lives in its own storage partition, so it can be a different Google account
// from the one used for Classroom and Gmail, and the app's own window never sees Google cookies.
const { BrowserWindow, session } = require("electron");

const PARTITION = "persist:college-os-ytmusic";
const LOGIN_URL =
  "https://accounts.google.com/AddSession?service=youtube&continue=" +
  encodeURIComponent("https://music.youtube.com/");
const ALLOWED_HOSTS = [/(^|\.)google\.com$/, /(^|\.)youtube\.com$/, /(^|\.)gstatic\.com$/, /(^|\.)googleusercontent\.com$/, /(^|\.)google\.[a-z.]+$/];

function isAllowed(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && ALLOWED_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

// Google refuses sign-in from user agents that announce an embedded framework.
function plainChromeUserAgent(ua) {
  return ua
    .replace(/\s?Electron\/\S+/i, "")
    .replace(/\s?college-os(-desktop)?\/\S+/i, "")
    .trim();
}

/** Build a Cookie header from youtube.com cookies only. Most specific domain wins a name clash. */
function youtubeCookieHeader(cookies) {
  const jar = new Map();
  const sorted = [...cookies].sort((a, b) => (a.domain || "").length - (b.domain || "").length);
  for (const c of sorted) {
    const domain = (c.domain || "").replace(/^\./, "");
    if (domain === "youtube.com" || domain.endsWith(".youtube.com")) jar.set(c.name, c.value);
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function hasSapisid(header) {
  return /(^|;\s*)(SAPISID|__Secure-3PAPISID)=/.test(header);
}

/**
 * Open the sign-in window. Resolves with a Cookie header, or null if the user closed it.
 * Every call starts from an empty partition, so "Switch account" really asks again.
 */
async function signInToYouTubeMusic(parent) {
  const ses = session.fromPartition(PARTITION);
  await ses.clearStorageData();
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setUserAgent(plainChromeUserAgent(session.defaultSession.getUserAgent()));

  const win = new BrowserWindow({
    width: 480,
    height: 720,
    parent: parent || undefined,
    modal: false,
    title: "Sign in to YouTube Music",
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!win.isDestroyed()) win.close();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 10 * 60 * 1000);

    const check = async (url) => {
      if (done) return;
      let host = "";
      try {
        host = new URL(url).hostname;
      } catch {
        return;
      }
      if (host !== "music.youtube.com") return;
      // The redirect that lands here sets the cookies; give them a moment to settle.
      for (let i = 0; i < 10 && !done; i += 1) {
        const header = youtubeCookieHeader(await ses.cookies.get({}));
        if (hasSapisid(header)) return finish(header);
        await new Promise((r) => setTimeout(r, 500));
      }
    };

    win.webContents.on("did-navigate", (_e, url) => void check(url));
    win.webContents.on("did-navigate-in-page", (_e, url) => void check(url));
    win.webContents.on("will-navigate", (event, url) => {
      if (!isAllowed(url)) event.preventDefault();
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowed(url)) win.loadURL(url);
      return { action: "deny" };
    });
    win.on("closed", () => finish(null));
    win.loadURL(LOGIN_URL);
  });
}

module.exports = { signInToYouTubeMusic, youtubeCookieHeader, hasSapisid, plainChromeUserAgent, isAllowed };
