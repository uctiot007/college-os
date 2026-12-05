// "Shield": Brave-style network ad & tracker blocking for the app window.
//
// Uses Ghostery's open-source blocker with the EasyList / EasyPrivacy based prebuilt lists
// (the same filter-list approach Brave Shields uses). Lists are cached in userData so the app
// works offline after the first successful download. If the lists cannot be loaded at all, a
// small built-in domain list still blocks the most common ad and tracking hosts.
//
// Note: YouTube's terms do not allow blocking ads inside its embedded player. The user can
// turn Shield off at any time from Settings.

const fs = require("fs");
const path = require("path");

const FALLBACK_BLOCKED_HOSTS = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "google-analytics.com",
  "googletagmanager.com",
  "googletagservices.com",
  "adservice.google.com",
  "pagead2.googlesyndication.com",
  "imasdk.googleapis.com",
  "connect.facebook.net",
  "scorecardresearch.com",
  "adnxs.com",
  "criteo.com",
  "taboola.com",
  "outbrain.com",
  "hotjar.com",
  "mixpanel.com",
  "segment.io",
  "amazon-adsystem.com",
  "ads-twitter.com",
];

// Hosts the app itself needs; never blocked by the fallback list.
const ALWAYS_ALLOWED = ["127.0.0.1", "localhost"];

// The YouTube player and everything it loads are left alone: YouTube's terms don't allow blocking
// inside its embedded player, and the EasyList-based lists were blocking requests the player needs,
// so music would not start.
const YOUTUBE_PLAYER_DOMAINS = ["youtube.com", "youtube-nocookie.com", "googlevideo.com", "ytimg.com", "ggpht.com"];
const YOUTUBE_EXCEPTIONS = YOUTUBE_PLAYER_DOMAINS.flatMap((d) => [`@@||${d}^`, `@@||${d}^$document`]);

function isYouTubeHost(host) {
  return YOUTUBE_PLAYER_DOMAINS.some((d) => hostMatches(host, d));
}

function fromYouTubePlayer(details) {
  for (const u of [details.referrer, details.frame && details.frame.url]) {
    if (!u) continue;
    try {
      if (isYouTubeHost(new URL(u).hostname)) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

function hostMatches(host, domain) {
  return host === domain || host.endsWith("." + domain);
}

function isFallbackBlocked(url) {
  try {
    const { hostname } = new URL(url);
    if (ALWAYS_ALLOWED.includes(hostname) || isYouTubeHost(hostname)) return false;
    return FALLBACK_BLOCKED_HOSTS.some((d) => hostMatches(hostname, d));
  } catch {
    return false;
  }
}

class Shield {
  constructor({ userDataDir, logger = console }) {
    this.userDataDir = userDataDir;
    this.logger = logger;
    this.blocker = null;
    this.mode = "off"; // "lists" | "fallback" | "off"
    this.enabled = false;
    this.session = null;
    this.blockedCount = 0;
    this.recent = [];
    this._fallbackHandlerInstalled = false;
  }

  _record(url) {
    this.blockedCount += 1;
    try {
      const host = new URL(url).hostname;
      this.recent.unshift(host);
      this.recent = this.recent.slice(0, 20);
    } catch {
      // ignore malformed URLs
    }
  }

  async _loadLists() {
    if (this.blocker) return this.blocker;
    // Lazy require so the app still starts if the dependency is missing in a dev checkout.
    const { ElectronBlocker } = require("@ghostery/adblocker-electron");
    const cachePath = path.join(this.userDataDir, "shield-engine.bin");
    this.blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: cachePath,
      read: fs.promises.readFile,
      write: fs.promises.writeFile,
    });
    this.blocker.updateFromDiff({ added: YOUTUBE_EXCEPTIONS });
    this.blocker.on("request-blocked", (request) => this._record(request.url));
    return this.blocker;
  }

  _installFallback(session) {
    if (this._fallbackHandlerInstalled) return;
    session.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (details, callback) => {
      if (this.enabled && this.mode === "fallback" && !fromYouTubePlayer(details) && isFallbackBlocked(details.url)) {
        this._record(details.url);
        callback({ cancel: true });
        return;
      }
      callback({});
    });
    this._fallbackHandlerInstalled = true;
  }

  async enable(session) {
    this.session = session;
    this.enabled = true;
    try {
      const blocker = await this._loadLists();
      blocker.enableBlockingInSession(session);
      this.mode = "lists";
    } catch (err) {
      this.logger.warn("Shield: filter lists unavailable, using built-in list:", err && err.message);
      this._installFallback(session);
      this.mode = "fallback";
    }
    return this.status();
  }

  disable() {
    this.enabled = false;
    if (this.blocker && this.session && this.mode === "lists") {
      try {
        this.blocker.disableBlockingInSession(this.session);
      } catch {
        // ignore
      }
    }
    this.mode = "off";
    return this.status();
  }

  status() {
    return {
      enabled: this.enabled,
      mode: this.mode,
      blockedCount: this.blockedCount,
      recent: this.recent.slice(0, 8),
    };
  }
}

module.exports = { Shield, isFallbackBlocked, FALLBACK_BLOCKED_HOSTS, YOUTUBE_EXCEPTIONS, fromYouTubePlayer };
