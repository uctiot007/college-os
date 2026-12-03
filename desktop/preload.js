// Minimal, typed bridge. The renderer gets no Node or Electron APIs, only these calls.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("collegeOSDesktop", {
  isDesktop: true,
  platform: process.platform,
  getApiToken: () => ipcRenderer.invoke("cos:get-api-token"),
  shield: {
    status: () => ipcRenderer.invoke("cos:shield-status"),
    setEnabled: (enabled) => ipcRenderer.invoke("cos:shield-set", Boolean(enabled)),
  },
  classroom: {
    show: (bounds) => ipcRenderer.invoke("cos:classroom-show", bounds),
    hide: () => ipcRenderer.invoke("cos:classroom-hide"),
    nav: (cmd) => ipcRenderer.invoke("cos:classroom-nav", String(cmd)),
    load: (url) => ipcRenderer.invoke("cos:classroom-load", String(url)),
    signOut: () => ipcRenderer.invoke("cos:classroom-sign-out"),
    state: () => ipcRenderer.invoke("cos:classroom-state"),
    onState: (cb) => {
      const listener = (_e, st) => cb(st);
      ipcRenderer.on("cos:classroom-state", listener);
      return () => ipcRenderer.removeListener("cos:classroom-state", listener);
    },
  },
  ytMusic: {
    signIn: () => ipcRenderer.invoke("cos:ytm-sign-in"),
  },
  openExternal: (url) => ipcRenderer.invoke("cos:open-external", String(url)),
});
