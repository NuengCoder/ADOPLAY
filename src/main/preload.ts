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
