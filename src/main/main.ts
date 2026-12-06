/**
 * Electron 主进程：创建窗口、原生菜单、文件对话框、日志与在线音乐 IPC。
 * 只负责「外壳」相关的工作，播放逻辑全部在渲染进程的 MVC 中完成。
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from "electron";
import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type {
  AppLanguage,
  AppSettings,
  DownloadResult,
  LogLevel,
  MenuAction,
  OnlineProvider,
  OnlineTrackRef,
  OpenResult,
  SavedState,
} from "../shared/types";
import { SUPPORTED, describePaths, downloadDirectAudio, writeJsonAtomic } from "./files";
import { initLogFile, logFilePath, writeLog } from "./log";
import { downloadOnlineTrack, preparePreview, searchOnline } from "./online";
import { currentUser, initAuth, oauthProviders, oauthSignIn, signIn, signOut, signUp } from "./auth";
import { installTool, toolsStatus } from "./tools";
import { initSettings, loadSettings, saveSettings, settingsPath } from "./settings";
import { recognizePcm } from "./recognize";
import { loadOAuthEnv } from "./env";

// 便携版与自动化测试可通过 ADOPLAY_USER_DATA 使用独立的配置目录。
const userDataOverride = process.env.ADOPLAY_USER_DATA;
if (userDataOverride) app.setPath("userData", path.resolve(userDataOverride));

let mainWindow: BrowserWindow | null = null;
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

  try {
    await writeJsonAtomic(stateFile, state);
  } catch (error) {
    await writeLog("WARN", "保存播放列表失败", String(error));
  }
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

interface MenuText {
  file: string;
  openFile: string;
  openFolder: string;
  online: string;
  quit: string;
  play: string;
  toggle: string;
  stop: string;
  prev: string;
  next: string;
  mute: string;
  help: string;
  logs: string;
  about: string;
  aboutTitle: string;
  aboutMessage: string;
  ok: string;
  version: string;
  stack: string;
  arch: string;
  logFile: string;
}

const MENU_TEXT: Record<AppLanguage, MenuText> = {
  zh: {
    file: "文件(F)",
    openFile: "打开音频文件…",
    openFolder: "打开音频文件夹…",
    online: "在线搜索下载…",
    quit: "退出",
    play: "播放(P)",
    toggle: "播放 / 暂停",
    stop: "停止",
    prev: "上一首",
    next: "下一首",
    mute: "静音切换",
    help: "帮助(H)",
    logs: "打开日志文件位置",
    about: "关于 ADOPLAY",
    aboutTitle: "关于 ADOPLAY",
    aboutMessage: "ADOPLAY 桌面音频播放器",
    ok: "好的",
    version: "版本：",
    stack: "技术栈：",
    arch: "架构：",
    logFile: "日志文件：",
  },
  en: {
    file: "File",
    openFile: "Open audio file…",
    openFolder: "Open audio folder…",
    online: "Search & download online…",
    quit: "Quit",
    play: "Play",
    toggle: "Play / Pause",
    stop: "Stop",
    prev: "Previous",
    next: "Next",
    mute: "Toggle mute",
    help: "Help",
    logs: "Open log file location",
    about: "About ADOPLAY",
    aboutTitle: "About ADOPLAY",
    aboutMessage: "ADOPLAY desktop audio player",
    ok: "OK",
    version: "Version: ",
    stack: "Stack: ",
    arch: "Architecture: ",
    logFile: "Log file: ",
  },
  lo: {
    file: "ໄຟລ໌",
    openFile: "ເປີດໄຟລ໌ສຽງ…",
    openFolder: "ເປີດໂຟນເດີສຽງ…",
    online: "ຄົ້ນຫາ ແລະ ດາວໂຫລດອອນລາຍ…",
    quit: "ອອກ",
    play: "ຫຼິ້ນ",
    toggle: "ຫຼິ້ນ / ຢຸດຊົ່ວຄາວ",
    stop: "ຢຸດ",
    prev: "ກ່ອນໜ້າ",
    next: "ຕໍ່ໄປ",
    mute: "ສະຫຼັບປິດສຽງ",
    help: "ຊ່ວຍເຫຼືອ",
    logs: "ເປີດຕຳແໜ່ງໄຟລ໌ບັນທຶກ",
    about: "ກ່ຽວກັບ ADOPLAY",
    aboutTitle: "ກ່ຽວກັບ ADOPLAY",
    aboutMessage: "ເຄື່ອງຫຼິ້ນສຽງເດສະທັອບ ADOPLAY",
    ok: "ຕົກລົງ",
    version: "ເວີຊັນ: ",
    stack: "ເທັກໂນໂລຢີ: ",
    arch: "ສະຖາປັດຕະຍະກຳ: ",
    logFile: "ໄຟລ໌ບັນທຶກ: ",
  },
  vi: {
    file: "Tệp",
    openFile: "Mở tệp âm thanh…",
    openFolder: "Mở thư mục âm thanh…",
    online: "Tìm và tải trực tuyến…",
    quit: "Thoát",
    play: "Phát",
    toggle: "Phát / Tạm dừng",
    stop: "Dừng",
    prev: "Bài trước",
    next: "Bài tiếp",
    mute: "Bật/tắt tiếng",
    help: "Trợ giúp",
    logs: "Mở vị trí tệp nhật ký",
    about: "Giới thiệu ADOPLAY",
    aboutTitle: "Giới thiệu ADOPLAY",
    aboutMessage: "Trình phát âm thanh máy tính ADOPLAY",
    ok: "OK",
    version: "Phiên bản: ",
    stack: "Công nghệ: ",
    arch: "Kiến trúc: ",
    logFile: "Tệp nhật ký: ",
  },
  th: {
    file: "ไฟล์",
    openFile: "เปิดไฟล์เสียง…",
    openFolder: "เปิดโฟลเดอร์เสียง…",
    online: "ค้นหาและดาวน์โหลดออนไลน์…",
    quit: "ออก",
    play: "เล่น",
    toggle: "เล่น / หยุดชั่วคราว",
    stop: "หยุด",
    prev: "ก่อนหน้า",
    next: "ถัดไป",
    mute: "เปิด/ปิดเสียง",
    help: "ช่วยเหลือ",
    logs: "เปิดตำแหน่งไฟล์บันทึก",
    about: "เกี่ยวกับ ADOPLAY",
    aboutTitle: "เกี่ยวกับ ADOPLAY",
    aboutMessage: "โปรแกรมเล่นเสียงบนเดสก์ท็อป ADOPLAY",
    ok: "ตกลง",
    version: "เวอร์ชัน: ",
    stack: "เทคโนโลยี: ",
    arch: "สถาปัตยกรรม: ",
    logFile: "ไฟล์บันทึก: ",
  },
};

function buildMenu(language: AppLanguage = "zh"): void {
  const text = MENU_TEXT[language];
  const menu = Menu.buildFromTemplate([
    {
      label: text.file,
      submenu: [
        { label: text.openFile, accelerator: "CmdOrCtrl+O", click: () => sendMenu("open") },
        {
          label: text.openFolder,
          accelerator: "CmdOrCtrl+Shift+O",
          click: () => sendMenu("open-folder"),
        },
        {
          label: text.online,
          accelerator: "CmdOrCtrl+D",
          click: () => sendMenu("download"),
        },
        { type: "separator" },
        { label: text.quit, role: "quit" },
      ],
    },
    {
      label: text.play,
      submenu: [
        { label: text.toggle, click: () => sendMenu("toggle") },
        { label: text.stop, click: () => sendMenu("stop") },
        { type: "separator" },
        { label: text.prev, click: () => sendMenu("prev") },
        { label: text.next, click: () => sendMenu("next") },
        { type: "separator" },
        { label: text.mute, click: () => sendMenu("mute") },
      ],
    },
    {
      label: text.help,
      submenu: [
        {
          label: text.logs,
          click: () => {
            void writeLog("INFO", "打开日志目录", logFilePath());
            if (logFilePath()) shell.showItemInFolder(logFilePath());
          },
        },
        {
          label: text.about,
          click: () => {
            void dialog.showMessageBox({
              type: "info",
              title: text.aboutTitle,
              message: text.aboutMessage,
              detail:
                `${text.version}${app.getVersion()}\n` +
                `${text.stack}Electron + TypeScript + Bun\n` +
                `${text.arch}MVC + 播放器状态机\n` +
                `${text.logFile}${logFilePath()}`,
              buttons: [text.ok],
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

/** 合法的在线来源。 */
const PROVIDERS = new Set<OnlineProvider>(["youtube", "bilibili", "soundcloud"]);

function asProvider(value: unknown): OnlineProvider | null {
  return typeof value === "string" && PROVIDERS.has(value as OnlineProvider)
    ? (value as OnlineProvider)
    : null;
}

/** 校验渲染进程传来的搜索结果引用，避免把任意 URL 交给下载器。 */
function asTrackRef(value: unknown): OnlineTrackRef | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const source = asProvider(raw.source);
  if (!source) return null;
  if (typeof raw.id !== "string" || raw.id.length === 0) return null;
  if (typeof raw.url !== "string" || !/^https?:\/\//i.test(raw.url)) return null;
  return { id: raw.id, source, url: raw.url };
}

function registerIpc(): void {
  ipcMain.handle("dialog:open", async (): Promise<OpenResult> => {
    const options: Electron.OpenDialogOptions = {
      title: "选择音频文件",
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: "音频文件", extensions: ["mp3", "wav", "ogg", "flac", "m4a", "webm"] },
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
    return downloadDirectAudio(url);
  });

  ipcMain.handle("online:search", async (_event, query: unknown, provider: unknown) => {
    if (typeof query !== "string") return { ok: false as const, error: "请输入搜索关键词" };
    return searchOnline(query, asProvider(provider) ?? "youtube");
  });

  ipcMain.handle("online:preview", async (_event, track: unknown) => {
    const ref = asTrackRef(track);
    if (!ref) return { ok: false as const, error: "搜索结果无效，请重新搜索" };
    return preparePreview(ref);
  });

  ipcMain.handle("online:download", async (_event, track: unknown, title: unknown) => {
    const ref = asTrackRef(track);
    if (!ref) return { ok: false as const, error: "搜索结果无效，请重新搜索" };
    return downloadOnlineTrack(ref, typeof title === "string" ? title : "");
  });

  ipcMain.handle("tools:status", () => toolsStatus());

  ipcMain.handle("tools:install", async (_event, tool: unknown) => {
    if (tool !== "yt-dlp" && tool !== "ffmpeg") {
      return { ok: false as const, error: "未知的工具" };
    }
    return installTool(tool);
  });

  ipcMain.handle("auth:current", () => currentUser());

  ipcMain.handle("auth:signup", async (_event, email: unknown, password: unknown, name: unknown) => {
    if (typeof email !== "string" || typeof password !== "string") {
      return { ok: false as const, error: "请输入邮箱和密码" };
    }
    return signUp(email, password, typeof name === "string" ? name : "");
  });

  ipcMain.handle("auth:signin", async (_event, email: unknown, password: unknown) => {
    if (typeof email !== "string" || typeof password !== "string") {
      return { ok: false as const, error: "请输入邮箱和密码" };
    }
    return signIn(email, password);
  });

  ipcMain.handle("auth:signout", () => signOut());

  ipcMain.handle("auth:providers", () => oauthProviders());

  ipcMain.handle("auth:oauth", async (_event, provider: unknown) => {
    if (provider !== "google" && provider !== "github") {
      return { ok: false as const, error: "不支持的登录方式" };
    }
    return oauthSignIn(provider);
  });

  ipcMain.handle("settings:get", () => loadSettings());

  ipcMain.handle("settings:save", async (_event, patch: unknown) => {
    if (!patch || typeof patch !== "object") return loadSettings();

    const raw = patch as Record<string, unknown>;
    const allowed: Partial<AppSettings> = {};
    if (typeof raw.language === "string") allowed.language = raw.language as AppSettings["language"];
    if (typeof raw.defaultProvider === "string") {
      allowed.defaultProvider = raw.defaultProvider as AppSettings["defaultProvider"];
    }
    if (typeof raw.googleClientId === "string") allowed.googleClientId = raw.googleClientId;
    if (typeof raw.googleClientSecret === "string") {
      allowed.googleClientSecret = raw.googleClientSecret;
    }
    if (typeof raw.githubClientId === "string") allowed.githubClientId = raw.githubClientId;

    const saved = await saveSettings(allowed);
    buildMenu(saved.language);
    return saved;
  });

  ipcMain.handle("app:openExternal", async (_event, url: unknown) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
    await shell.openExternal(url);
  });

  ipcMain.handle("app:openConfigDir", () => shell.openPath(path.dirname(settingsPath())));

  ipcMain.handle("recognize:audio", async (_event, pcm: unknown) => {
    let buffer: Buffer;
    if (pcm instanceof ArrayBuffer) {
      buffer = Buffer.from(pcm);
    } else if (ArrayBuffer.isView(pcm)) {
      buffer = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    } else {
      return { ok: false as const, error: "录音数据无效" };
    }

    if (buffer.byteLength > 20 * 1024 * 1024) {
      return { ok: false as const, error: "录音数据过大" };
    }
    return recognizePcm(buffer);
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

  ipcMain.handle("log:path", () => logFilePath());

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
  // 打包时 .env 会随 dist 进入 asar；开发时读取项目根目录。
  const envFile = loadOAuthEnv([
    process.env.ADOPLAY_ENV_FILE ?? "",
    path.join(process.cwd(), ".env"),
    path.join(app.getAppPath(), ".env"),
    path.join(app.getAppPath(), "dist", ".env"),
    path.join(__dirname, "..", ".env"),
    path.join(process.resourcesPath, ".env"),
    path.join(path.dirname(process.execPath), ".env"),
  ]);
  if (envFile) console.log(`[env] OAuth credentials loaded from ${envFile}`);

  const userData = app.getPath("userData");
  stateFile = path.join(userData, "state.json");

  try {
    await mkdir(userData, { recursive: true });
  } catch {
    // 目录已存在时无需处理。
  }

  initLogFile(userData);
  initAuth(userData);
  initSettings(userData);
  if (envFile) await writeLog("INFO", "加载 OAuth 配置", envFile);
  await writeLog("INFO", "应用启动", `版本 ${app.getVersion()}`);

  registerIpc();
  buildMenu((await loadSettings()).language);

  // 识曲需要麦克风；只放行 media，其余权限保持拒绝。
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === "media");
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return permission === "media";
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  void writeLog("INFO", "应用退出", "所有窗口已关闭");
  app.quit();
});
