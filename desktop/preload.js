const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("collegeOSDesktop", {
  platform: process.platform,
  isDesktop: true,
});
