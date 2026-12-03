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
    open: (url) => ipcRenderer.invoke("cos:classroom-open", url ? String(url) : undefined),
  },
  openExternal: (url) => ipcRenderer.invoke("cos:open-external", String(url)),
});
