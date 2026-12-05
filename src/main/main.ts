/**
 * Electron 主进程：创建窗口、原生菜单、文件对话框与日志文件。
 * 只负责「外壳」相关的工作，播放逻辑全部在渲染进程的 MVC 中完成。
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { appendFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  LogLevel,
  MenuAction,
  OpenResult,
  RejectedFile,
  SavedState,
  Track,
} from "../shared/types";

/** 支持的音频扩展名。 */
const SUPPORTED = new Set([".mp3", ".wav", ".ogg", ".flac", ".m4a"]);

// 便携版与自动化测试可通过 ADOPLAY_USER_DATA 使用独立的配置目录。
const userDataOverride = process.env.ADOPLAY_USER_DATA;
if (userDataOverride) app.setPath("userData", path.resolve(userDataOverride));

let mainWindow: BrowserWindow | null = null;
let logFile = "";
let stateFile = "";

/** 校验从磁盘读到的状态，避免损坏或恶意内容影响启动。 */
function sanitizeState(value: unknown): SavedState | null {
  if (!value || typeof value !== "object") return null;

  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.tracks)) return null;

  const tracks = raw.tracks
    .filter((item): item is string => typeof item === "string" && item.length > 0)
    .slice(0, 500);

  const volume =
    typeof raw.volume === "number" && Number.isFinite(raw.volume)
      ? Math.min(Math.max(Math.round(raw.volume), 0), 100)
      : 80;

  const currentIndex =
    typeof raw.currentIndex === "number" && Number.isInteger(raw.currentIndex)
      ? Math.min(Math.max(raw.currentIndex, -1), tracks.length - 1)
      : -1;

  return { tracks, currentIndex, volume };
}

/** 原子写入状态文件（先写临时文件再重命名），避免中断时留下半个文件。 */
async function saveState(value: SavedState): Promise<void> {
  const state = sanitizeState(value);
  if (!state || !stateFile) return;

  const temp = `${stateFile}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(state, null, 2), "utf8");
    await rename(temp, stateFile);
  } catch (error) {
    await writeLog("WARN", "保存播放列表失败", String(error));
  }
}

/** 把时间格式化为「2026-12-01 15:30:12」。 */
function timestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/** 追加一行日志：时间 级别 事件 详情。 */
async function writeLog(level: LogLevel, event: string, detail = ""): Promise<void> {
  const line = `${timestamp()} ${level} ${event}${detail ? ` ${detail}` : ""}\n`;
  process.stdout.write(line);
  if (!logFile) return;
  try {
    await appendFile(logFile, line, "utf8");
  } catch {
    // 日志写入失败不应影响播放器运行。
  }
}

/** 校验路径并转换为曲目描述；失败时返回拒绝原因。 */
async function describeTrack(filePath: string): Promise<Track | RejectedFile> {
  const name = path.basename(filePath);
  const format = path.extname(filePath).slice(1).toUpperCase();

  if (!SUPPORTED.has(path.extname(filePath).toLowerCase())) {
    return { name, reason: `不支持的格式（${format || "未知"}）` };
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) return { name, reason: "不是有效的文件" };
    if (info.size === 0) return { name, reason: "文件为空或已损坏" };
  } catch {
    return { name, reason: "文件不存在或无法读取" };
  }

  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    path: filePath,
    url: pathToFileURL(filePath).href,
    name: path.basename(filePath, path.extname(filePath)),
    format,
  };
}

/** 批量校验路径，挑出可播放的曲目与被拒绝的文件。 */
async function describePaths(filePaths: string[]): Promise<OpenResult> {
  const tracks: Track[] = [];
  const rejected: RejectedFile[] = [];

  for (const filePath of filePaths) {
    const result = await describeTrack(filePath);
    if ("reason" in result) rejected.push(result);
    else tracks.push(result);
  }

  return { tracks, rejected };
}

/** 从启动参数中挑出音频文件路径。 */
function commandLineAudioPaths(): string[] {
  return process.argv.slice(1).filter((arg) => {
    if (arg.startsWith("-")) return false;
    const extension = path.extname(arg).toLowerCase();
    return extension.length > 0 && SUPPORTED.has(extension);
  });
}

function sendMenu(action: MenuAction): void {
  mainWindow?.webContents.send("menu:action", action);
}

function buildMenu(): void {
  const menu = Menu.buildFromTemplate([
    {
      label: "文件(F)",
      submenu: [
        { label: "打开音频文件…", accelerator: "CmdOrCtrl+O", click: () => sendMenu("open") },
        { type: "separator" },
        { label: "退出", role: "quit" },
      ],
    },
    {
      label: "播放(P)",
      submenu: [
        { label: "播放 / 暂停", click: () => sendMenu("toggle") },
        { label: "停止", click: () => sendMenu("stop") },
        { type: "separator" },
        { label: "上一首", click: () => sendMenu("prev") },
        { label: "下一首", click: () => sendMenu("next") },
        { type: "separator" },
        { label: "静音切换", click: () => sendMenu("mute") },
      ],
    },
    {
      label: "帮助(H)",
      submenu: [
        {
          label: "打开日志文件位置",
          click: () => {
            void writeLog("INFO", "打开日志目录", logFile);
            if (logFile) shell.showItemInFolder(logFile);
          },
        },
        {
          label: "关于 ADOPLAY",
          click: () => {
            void dialog.showMessageBox({
              type: "info",
              title: "关于 ADOPLAY",
              message: "ADOPLAY 桌面音频播放器",
              detail:
                `版本：${app.getVersion()}\n` +
                `技术栈：Electron + TypeScript + Bun\n` +
                `架构：MVC + 播放器状态机\n` +
                `日志文件：${logFile}`,
              buttons: ["好的"],
            });
          },
        },
      ],
    },
  ]);

  Menu.setApplicationMenu(menu);
}

/**
 * 应用根目录。
 * 注意：Bun 在打包时会把 __dirname 内联成源码路径，因此这里改用 app.getAppPath()，
 * 开发时指向项目根目录，打包后指向 app.asar。
 */
function fromAppRoot(...segments: string[]): string {
  return path.join(app.getAppPath(), ...segments);
}

/** 窗口 / 任务栏图标：开发时取 assets，打包后取 extraResources 复制到 resources/app.ico。 */
function resolveIconPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, "app.ico")
    : fromAppRoot("assets/app.ico");
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 840,
    minHeight: 560,
    backgroundColor: "#000000",
    icon: resolveIconPath(),
    title: "ADOPLAY 桌面音频播放器",
    show: false,
    webPreferences: {
      preload: fromAppRoot("dist/main/preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());

  // 启动时命令行传入的音频文件（也用于「打开方式」关联）。
  mainWindow.webContents.on("did-finish-load", () => {
    const files = commandLineAudioPaths();
    if (files.length === 0) return;
    void describePaths(files).then((result) => {
      mainWindow?.webContents.send("files:open", result);
    });
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void mainWindow.loadFile(fromAppRoot("dist/renderer/index.html"));
}

function registerIpc(): void {
  ipcMain.handle("dialog:open", async (): Promise<OpenResult> => {
    const options: Electron.OpenDialogOptions = {
      title: "选择音频文件",
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: "音频文件", extensions: ["mp3", "wav", "ogg", "flac", "m4a"] },
        { name: "全部文件", extensions: ["*"] },
      ],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);

    await writeLog("INFO", "打开文件对话框", `选择 ${result.filePaths.length} 个文件`);
    if (result.canceled || result.filePaths.length === 0) return { tracks: [], rejected: [] };
    return describePaths(result.filePaths);
  });

  ipcMain.handle("files:describe", async (_event, paths: string[]): Promise<OpenResult> => {
    if (!Array.isArray(paths)) return { tracks: [], rejected: [] };
    const result = await describePaths(paths);
    await writeLog("INFO", "校验音频文件", `接受 ${result.tracks.length} 个 / 拒绝 ${result.rejected.length} 个`);
    return result;
  });

  ipcMain.on("log:write", (_event, level: LogLevel, event: string, detail: string) => {
    void writeLog(level, event, detail);
  });

  ipcMain.handle("log:path", () => logFile);

  ipcMain.handle("state:load", async (): Promise<SavedState | null> => {
    try {
      const raw = await readFile(stateFile, "utf8");
      return sanitizeState(JSON.parse(raw));
    } catch {
      return null;
    }
  });

  ipcMain.on("state:save", (_event, state: SavedState) => {
    void saveState(state);
  });
}

app.whenReady().then(async () => {
  logFile = path.join(app.getPath("userData"), "adoplay.log");
  stateFile = path.join(app.getPath("userData"), "state.json");
  try {
    await mkdir(path.dirname(logFile), { recursive: true });
  } catch {
    // 目录已存在时无需处理。
  }

  await writeLog("INFO", "应用启动", `版本 ${app.getVersion()}`);
  registerIpc();
  buildMenu();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  void writeLog("INFO", "应用退出", "所有窗口已关闭");
  app.quit();
});
