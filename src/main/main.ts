/**
 * Electron 主进程：创建窗口、原生菜单、文件对话框与日志文件。
 * 只负责「外壳」相关的工作，播放逻辑全部在渲染进程的 MVC 中完成。
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { appendFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  DownloadResult,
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

  // 每首曲目的位置（秒）；忽略非法值，最多保存 500 条，超过一天视为异常。
  const positions: Record<string, number> = {};
  if (raw.positions && typeof raw.positions === "object" && !Array.isArray(raw.positions)) {
    for (const [key, value] of Object.entries(raw.positions as Record<string, unknown>).slice(0, 500)) {
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
      positions[key] = Math.min(Math.round(value * 10) / 10, 24 * 60 * 60);
    }
  }

  return { tracks, currentIndex, volume, positions };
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

/** 递归扫描目录时的上限，避免误选硬盘根目录时卡死。 */
const MAX_SCANNED_FILES = 2000;
const MAX_SCAN_DEPTH = 8;
/** 在线下载的单个文件上限：200MB。 */
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;

/** 常见音频 Content-Type → 扩展名。 */
const AUDIO_TYPES: Record<string, string> = {
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/wave": ".wav",
  "audio/ogg": ".ogg",
  "application/ogg": ".ogg",
  "audio/flac": ".flac",
  "audio/x-flac": ".flac",
  "audio/mp4": ".m4a",
  "audio/x-m4a": ".m4a",
  "audio/aac": ".m4a",
};

/**
 * 把「文件或文件夹」展开为音频文件路径。
 * 缺失的路径原样保留，交给 describeTrack 给出「不存在」的拒绝原因；
 * 没有音频文件的空文件夹会以拒绝项返回，便于界面给出中文提示。
 */
async function collectAudioFiles(inputPaths: string[]): Promise<{ files: string[]; rejected: RejectedFile[] }> {
  const files: string[] = [];
  const rejected: RejectedFile[] = [];

  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_SCAN_DEPTH || files.length >= MAX_SCANNED_FILES) return;

    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      if (files.length >= MAX_SCANNED_FILES) return;
      const fullPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
        continue;
      }

      if (entry.isFile() && SUPPORTED.has(path.extname(entry.name).toLowerCase())) {
        files.push(fullPath);
      }
    }
  };

  for (const input of inputPaths) {
    let info;
    try {
      info = await stat(input);
    } catch {
      files.push(input);
      continue;
    }

    if (!info.isDirectory()) {
      files.push(input);
      continue;
    }

    const before = files.length;
    await walk(input, 0);
    const found = files.length - before;
    await writeLog("INFO", "扫描文件夹", `${input} 找到 ${found} 个音频文件`);

    if (found === 0) {
      rejected.push({ name: path.basename(input), reason: "文件夹中没有可播放的音频文件" });
    }
  }

  return { files, rejected };
}

/** 批量校验路径（支持文件夹），挑出可播放的曲目与被拒绝的文件。 */
async function describePaths(inputPaths: string[]): Promise<OpenResult> {
  const { files, rejected: emptyFolders } = await collectAudioFiles(inputPaths);
  const tracks: Track[] = [];
  const rejected: RejectedFile[] = [...emptyFolders];

  for (const filePath of files) {
    const result = await describeTrack(filePath);
    if ("reason" in result) rejected.push(result);
    else tracks.push(result);
  }

  return { tracks, rejected };
}

/** 在线下载的保存目录：默认「下载/ADOPLAY」，可用 ADOPLAY_DOWNLOAD_DIR 覆盖。 */
function downloadDirectory(): string {
  return process.env.ADOPLAY_DOWNLOAD_DIR
    ? path.resolve(process.env.ADOPLAY_DOWNLOAD_DIR)
    : path.join(app.getPath("downloads"), "ADOPLAY");
}

/** 去掉 Windows 文件名中的非法字符。 */
function safeFileName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "在线音频";
}

/** 避免覆盖同名文件：依次尝试「名字 (1)」「名字 (2)」… */
async function uniqueFilePath(directory: string, base: string, extension: string): Promise<string> {
  for (let index = 0; index < 1000; index += 1) {
    const suffix = index === 0 ? "" : ` (${index})`;
    const candidate = path.join(directory, `${base}${suffix}${extension}`);
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
  return path.join(directory, `${base}-${Date.now()}${extension}`);
}

/** 从 http(s) 链接下载音频到本地并返回曲目信息。 */
async function downloadAudio(rawUrl: string): Promise<DownloadResult> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "链接格式不正确，请粘贴 http(s):// 开头的音频地址" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "只支持 http(s) 链接" };
  }

  let response: Response;
  try {
    response = await fetch(url, { redirect: "follow" });
  } catch {
    return { ok: false, error: "无法连接网络或链接已失效" };
  }

  if (!response.ok) return { ok: false, error: `服务器返回 ${response.status}` };
  if (!response.body) return { ok: false, error: "服务器没有返回文件内容" };

  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  let nameFromUrl = "在线音频";
  try {
    nameFromUrl = decodeURIComponent(path.basename(url.pathname)) || "在线音频";
  } catch {
    // 非法转义时使用默认名字。
  }

  const urlExtension = path.extname(nameFromUrl).toLowerCase();
  const extension = SUPPORTED.has(urlExtension) ? urlExtension : AUDIO_TYPES[contentType];
  if (!extension) return { ok: false, error: "链接不是受支持的音频文件" };

  const baseName = safeFileName(path.basename(nameFromUrl, path.extname(nameFromUrl)));
  const directory = downloadDirectory();

  try {
    await mkdir(directory, { recursive: true });
  } catch {
    return { ok: false, error: "无法创建下载目录" };
  }

  const filePath = await uniqueFilePath(directory, baseName, extension);
  const total = Number(response.headers.get("content-length") ?? 0);
  let received = 0;

  const handle = await open(filePath, "w");
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      await handle.write(chunk);
      received += chunk.byteLength;
      if (received > MAX_DOWNLOAD_BYTES) throw new Error("文件超过 200MB");
      if (total > 0) {
        mainWindow?.webContents.send("download:progress", Math.round((received / total) * 100));
      }
    }
  } catch (error) {
    await handle.close();
    await rm(filePath, { force: true });
    const reason = error instanceof Error && error.message === "文件超过 200MB" ? error.message : "下载中断，请重试";
    await writeLog("ERROR", "下载失败", `${url.href}：${String(error)}`);
    return { ok: false, error: reason };
  }

  await handle.close();

  const track = await describeTrack(filePath);
  if ("reason" in track) {
    await rm(filePath, { force: true });
    return { ok: false, error: track.reason };
  }

  await writeLog(
    "INFO",
    "下载音频",
    `${url.href} → ${filePath}（${Math.max(1, Math.round(received / 1024))} KB）`,
  );
  return { ok: true, track };
}

/** 从启动参数中挑出音频文件或文件夹路径。 */
async function commandLineAudioPaths(): Promise<string[]> {
  const result: string[] = [];
  // 开发时 argv[1] 是应用目录（`electron .`），打包后 argv[1] 才是用户参数。
  const args = process.argv.slice(app.isPackaged ? 1 : 2);

  for (const arg of args) {
    if (arg.startsWith("-")) continue;

    const extension = path.extname(arg).toLowerCase();
    if (SUPPORTED.has(extension)) {
      result.push(arg);
      continue;
    }

    try {
      if ((await stat(arg)).isDirectory()) result.push(arg);
    } catch {
      // 不存在的参数交给 describePaths 报告。
    }
  }

  return result;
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
        {
          label: "打开音频文件夹…",
          accelerator: "CmdOrCtrl+Shift+O",
          click: () => sendMenu("open-folder"),
        },
        {
          label: "从网址下载音频…",
          accelerator: "CmdOrCtrl+D",
          click: () => sendMenu("download"),
        },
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
    void commandLineAudioPaths().then((files) => {
      if (files.length === 0) return;
      void describePaths(files).then((result) => {
        mainWindow?.webContents.send("files:open", result);
      });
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

  ipcMain.handle("dialog:open-folder", async (): Promise<OpenResult> => {
    const options: Electron.OpenDialogOptions = {
      title: "选择音频文件夹",
      properties: ["openDirectory", "multiSelections"],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);

    await writeLog("INFO", "打开文件夹对话框", `选择 ${result.filePaths.length} 个文件夹`);
    if (result.canceled || result.filePaths.length === 0) return { tracks: [], rejected: [] };
    return describePaths(result.filePaths);
  });

  ipcMain.handle("download:audio", async (_event, url: unknown): Promise<DownloadResult> => {
    if (typeof url !== "string" || url.trim().length === 0) {
      return { ok: false, error: "请先粘贴音频链接" };
    }
    return downloadAudio(url);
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
