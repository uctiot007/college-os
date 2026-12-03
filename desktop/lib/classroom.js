// Google Classroom inside the app: the real classroom.google.com in a native view that sits over
// a box in the Coursework page. It has its own storage partition (its own Google sign-in, which
// can be the college account while music uses another), runs sandboxed with no preload, and may
// only browse Google's own sites; any other link opens in the system browser.
const { WebContentsView, session, shell } = require("electron");

const PARTITION = "persist:college-os-classroom";
const HOME_URL = "https://classroom.google.com/";
// Explicit list: a pattern like google\.[a-z]+ would also match domains Google doesn't own.
const GOOGLE_HOST = /(^|\.)(google\.com|google\.co\.in|googleusercontent\.com|gstatic\.com|googleapis\.com|youtube\.com|youtube-nocookie\.com|ytimg\.com)$/i;

function isGoogleUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && GOOGLE_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

function isClassroomUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "classroom.google.com";
  } catch {
    return false;
  }
}

function plainChromeUserAgent(ua) {
  return ua.replace(/\s?Electron\/\S+/i, "").replace(/\s?college-os(-desktop)?\/\S+/i, "").trim();
}

class ClassroomHost {
  constructor() {
    this.view = null;
    this.window = null;
    this.visible = false;
  }

  _send(state) {
    if (this.window && !this.window.isDestroyed()) this.window.webContents.send("cos:classroom-state", state);
  }

  _state() {
    const wc = this.view.webContents;
    return {
      url: wc.getURL(),
      title: wc.getTitle(),
      loading: wc.isLoading(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
    };
  }

  ensure(win) {
    if (this.view && this.window === win) return this.view;
    this.window = win;
    const ses = session.fromPartition(PARTITION);
    ses.setUserAgent(plainChromeUserAgent(session.defaultSession.getUserAgent()));
    // Clipboard writes and fullscreen (slides, videos) only. No camera, mic, location, notifications.
    const allowed = new Set(["clipboard-sanitized-write", "fullscreen"]);
    ses.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
    ses.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));

    this.view = new WebContentsView({
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true },
    });
    const wc = this.view.webContents;
    wc.on("will-navigate", (event, url) => {
      if (!isGoogleUrl(url)) {
        event.preventDefault();
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      }
    });
    // Classroom opens Docs, Drive files and Meet links in new tabs: keep Google pages in the
    // view, send everything else to the browser.
    wc.setWindowOpenHandler(({ url }) => {
      if (isGoogleUrl(url)) wc.loadURL(url);
      else if (/^https?:\/\//i.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
    const push = () => this._send(this._state());
    for (const ev of ["did-navigate", "did-navigate-in-page", "did-start-loading", "did-stop-loading", "page-title-updated"]) {
      wc.on(ev, push);
    }
    this.view.setVisible(false);
    win.contentView.addChildView(this.view);
    wc.loadURL(HOME_URL);
    return this.view;
  }

  show(win, bounds) {
    const view = this.ensure(win);
    const b = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(1, Math.round(bounds.width)),
      height: Math.max(1, Math.round(bounds.height)),
    };
    view.setBounds(b);
    if (!this.visible) {
      view.setVisible(true);
      this.visible = true;
    }
    this._send(this._state());
    return b;
  }

  hide() {
    if (this.view && this.visible) {
      this.view.setVisible(false);
      this.visible = false;
    }
  }

  nav(cmd) {
    if (!this.view) return;
    const wc = this.view.webContents;
    if (cmd === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (cmd === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (cmd === "reload") wc.reload();
    else if (cmd === "home") wc.loadURL(HOME_URL);
    else if (cmd === "external") shell.openExternal(isGoogleUrl(wc.getURL()) ? wc.getURL() : HOME_URL);
  }

  load(url) {
    if (this.view && isClassroomUrl(url)) this.view.webContents.loadURL(url);
  }

  async signOut() {
    await session.fromPartition(PARTITION).clearStorageData();
    if (this.view) this.view.webContents.loadURL(HOME_URL);
  }

  state() {
    return this.view ? { ...this._state(), visible: this.visible } : null;
  }
}

module.exports = { ClassroomHost, isGoogleUrl, isClassroomUrl, HOME_URL, PARTITION };
