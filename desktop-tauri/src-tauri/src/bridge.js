// Injected into the app window's main frame at document start (never into the YouTube iframe).
// It gives the page the same `window.collegeOSDesktop` bridge the Electron preload did, built on
// Tauri's IPC. Only the local app page gets it; the Rust commands check the caller again.
(function () {
  if (location.protocol !== "http:" || location.hostname !== "127.0.0.1") return;
  if (window.collegeOSDesktop) return;
  var invoke = function (cmd, args) {
    return window.__TAURI_INTERNALS__.invoke(cmd, args || {});
  };
  var bridge = Object.freeze({
    isDesktop: true,
    shell: "tauri",
    platform: __COS_PLATFORM__,
    getApiToken: function () {
      return invoke("get_api_token");
    },
    classroom: Object.freeze({
      open: function (url) {
        return invoke("classroom_open", { url: url ? String(url) : null });
      },
    }),
    openExternal: function (url) {
      return invoke("open_external", { url: String(url) });
    },
  });
  Object.defineProperty(window, "collegeOSDesktop", { value: bridge, writable: false, configurable: false });

  // Links that leave the app open in the user's browser. Electron did this with will-navigate and
  // a window-open handler; here a click on an external https link is sent to the shell instead.
  // Bubble phase on window, so a React handler that already called preventDefault wins.
  window.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0) return;
    var el = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!el) return;
    var u;
    try {
      u = new URL(el.href, location.href);
    } catch (_) {
      return;
    }
    if (u.origin === location.origin) return;
    e.preventDefault();
    if (u.protocol === "https:") invoke("open_external", { url: u.href });
  });
})();
