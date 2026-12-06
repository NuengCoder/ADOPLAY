/**
 * 预加载脚本：通过 contextBridge 暴露最小可用的桥接接口。
 * 渲染进程不直接接触 Node 或 Electron API。
 */
import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AdoplayApi, LogLevel, MenuAction, OpenResult, SavedState } from "../shared/types";

const api: AdoplayApi = {
  openFiles: () => ipcRenderer.invoke("dialog:open"),
  openFolder: () => ipcRenderer.invoke("dialog:open-folder"),
  downloadAudio: (url: string) => ipcRenderer.invoke("download:audio", url),
  onDownloadProgress: (callback: (percent: number) => void) => {
    ipcRenderer.on("download:progress", (_event, percent: number) => callback(percent));
  },
  searchOnline: (query, provider) => ipcRenderer.invoke("online:search", query, provider),
  previewOnline: (track) => ipcRenderer.invoke("online:preview", track),
  downloadOnline: (track, title) => ipcRenderer.invoke("online:download", track, title),
  toolsStatus: () => ipcRenderer.invoke("tools:status"),
  installTool: (tool) => ipcRenderer.invoke("tools:install", tool),
  onToolProgress: (callback) => {
    ipcRenderer.on("tools:progress", (_event, progress) => callback(progress));
  },
  authCurrent: () => ipcRenderer.invoke("auth:current"),
  authSignUp: (email, password, name) => ipcRenderer.invoke("auth:signup", email, password, name),
  authSignIn: (email, password) => ipcRenderer.invoke("auth:signin", email, password),
  authSignOut: () => ipcRenderer.invoke("auth:signout"),
  authProviders: () => ipcRenderer.invoke("auth:providers"),
  authOAuth: (provider) => ipcRenderer.invoke("auth:oauth", provider),
  onDeviceCode: (callback) => {
    ipcRenderer.on("auth:device-code", (_event, info) => callback(info));
  },
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (patch) => ipcRenderer.invoke("settings:save", patch),
  openExternal: (url) => ipcRenderer.invoke("app:openExternal", url),
  openConfigDir: () => ipcRenderer.invoke("app:openConfigDir"),
  recognizeAudio: (pcm) => ipcRenderer.invoke("recognize:audio", pcm),
  describePaths: (paths) => ipcRenderer.invoke("files:describe", paths),
  pathForFile: (file) => webUtils.getPathForFile(file),
  log: (level: LogLevel, event: string, detail: string) =>
    ipcRenderer.send("log:write", level, event, detail),
  onMenuAction: (callback: (action: MenuAction) => void) => {
    ipcRenderer.on("menu:action", (_event, action: MenuAction) => callback(action));
  },
  onOpenRequested: (callback) => {
    ipcRenderer.on("files:open", (_event, result: OpenResult) => callback(result));
  },
  logPath: () => ipcRenderer.invoke("log:path"),
  loadState: () => ipcRenderer.invoke("state:load"),
  saveState: (state: SavedState) => ipcRenderer.send("state:save", state),
};

contextBridge.exposeInMainWorld("adoplay", api);
