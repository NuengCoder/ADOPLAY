/** 主进程与渲染进程共享的数据契约。 */

/** 播放器状态机：空闲 / 停止 / 播放中 / 暂停。 */
export type PlayerStatus = "idle" | "stopped" | "playing" | "paused";

/** 状态机事件。 */
export type PlayerEvent = "open" | "play" | "pause" | "stop" | "ended" | "error";

/**
 * 播放模式：
 * - normal 普通模式（默认）：播完当前曲目就停，不会自动切歌；
 * - one 单曲循环：播完从头重播同一首；
 * - all 列表循环：播完自动下一首，到末尾回到第一首。
 */
export type RepeatMode = "normal" | "one" | "all";

/** 一首曲目。url 为渲染进程可直接播放的 file:// 地址。 */
export interface Track {
  id: string;
  path: string;
  url: string;
  name: string;
  format: string;
}

/** 被拒绝的音频文件（格式不支持或路径无效）。 */
export interface RejectedFile {
  name: string;
  reason: string;
}

/** 打开 / 拖入文件后的结果。 */
export interface OpenResult {
  tracks: Track[];
  rejected: RejectedFile[];
}

/** 原生菜单派发给渲染进程的动作。 */
export type MenuAction =
  | "open"
  | "open-folder"
  | "download"
  | "toggle"
  | "stop"
  | "next"
  | "prev"
  | "mute";

/** 在线下载音频的结果。 */
export type DownloadResult =
  | { ok: true; track: Track }
  | { ok: false; error: string };

/** 在线搜索来源。 */
export type OnlineProvider = "youtube" | "bilibili" | "soundcloud";

/** 在线搜索返回的一条结果。 */
export interface OnlineTrack {
  /** 来源内的视频 id（YouTube 视频 id / B 站 BV 号 / SoundCloud id）。 */
  id: string;
  /** 来源，决定用哪种方式解析音频。 */
  source: OnlineProvider;
  title: string;
  author: string;
  /** 形如 03:45；直播等无时长时为空字符串。 */
  duration: string;
  thumbnail: string;
  /** 可打开的原视频地址，也是下载 / 解析时使用的地址。 */
  url: string;
}

/** 试听 / 下载时只需要结果的关键字段。 */
export interface OnlineTrackRef {
  id: string;
  source: OnlineProvider;
  url: string;
}

/** 在线搜索结果。 */
export type OnlineSearchResult =
  | { ok: true; results: OnlineTrack[] }
  | { ok: false; error: string };

/** 试听地址：主进程解析出的音频流经本地代理转发，避免跨域与防盗链。 */
export type OnlineStreamResult =
  | { ok: true; streamUrl: string; title: string; author: string; duration: number }
  | { ok: false; error: string };

// ── 内置工具（yt-dlp / ffmpeg）──────────────────────────────────────────

export type ToolName = "yt-dlp" | "ffmpeg";

export type ToolSource = "bundled" | "downloaded" | "system";

/** 一个外部工具的状态。 */
export interface ToolInfo {
  installed: boolean;
  /** 可执行文件路径；未安装时为空字符串。 */
  path: string;
  source: ToolSource | "";
  version: string;
}

export interface ToolsStatus {
  ytdlp: ToolInfo;
  ffmpeg: ToolInfo;
}

/** 工具下载进度。 */
export interface ToolProgress {
  tool: ToolName;
  percent: number;
  received: number;
  total: number;
}

export type ToolInstallResult =
  | { ok: true; status: ToolsStatus }
  | { ok: false; error: string };

// ── 账号 ────────────────────────────────────────────────────────────────

export type AuthProvider = "email" | "google" | "github";

/** 已登录用户的公开信息（不含密码与盐）。 */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  provider: AuthProvider;
  createdAt: string;
}

export type AuthResult = { ok: true; user: AuthUser } | { ok: false; error: string };

/** 当前环境配置了哪些第三方登录。 */
export interface OAuthProviders {
  google: boolean;
  github: boolean;
}

/** GitHub 设备码登录时需要展示给用户的信息。 */
export interface DeviceCodeInfo {
  userCode: string;
  verificationUri: string;
}

// ── 设置与识曲 ──────────────────────────────────────────────────────────

export type AppLanguage = "zh" | "en" | "lo" | "vi" | "th";

/** 应用设置，保存在 %APPDATA%/ADOPLAY/settings.json。 */
export interface AppSettings {
  language: AppLanguage;
  defaultProvider: OnlineProvider;
  googleClientId: string;
  googleClientSecret: string;
  githubClientId: string;
}

/** 识曲结果里的外部音乐服务链接。 */
export interface RecognitionProvider {
  name: string;
  url: string;
}

export type RecognitionResult =
  | {
      ok: true;
      title: string;
      artist: string;
      album: string;
      year: string;
      cover: string;
      genre: string;
      shazamUrl: string;
      providers: RecognitionProvider[];
    }
  | { ok: false; error: string };

export type LogLevel = "INFO" | "WARN" | "ERROR";

/** 持久化的播放器状态：下次启动时恢复列表、当前曲目、音量与每首的位置。 */
export interface SavedState {
  /** 曲目文件路径，按列表顺序。 */
  tracks: string[];
  /** 当前选中的曲目索引，-1 表示没有选中。 */
  currentIndex: number;
  /** 音量百分比 0-100。 */
  volume: number;
  /** 每首曲目的最后播放位置（秒），键为文件路径。 */
  positions: Record<string, number>;
}

/** 预加载脚本暴露给渲染进程的桥接接口。 */
export interface AdoplayApi {
  openFiles(): Promise<OpenResult>;
  openFolder(): Promise<OpenResult>;
  /** 直接下载 http(s) 音频链接。 */
  downloadAudio(url: string): Promise<DownloadResult>;
  onDownloadProgress(callback: (percent: number) => void): void;
  /** 在线搜索（YouTube / Bilibili / SoundCloud）。 */
  searchOnline(query: string, provider: OnlineProvider): Promise<OnlineSearchResult>;
  /** 为某条搜索结果准备试听地址。 */
  previewOnline(track: OnlineTrackRef): Promise<OnlineStreamResult>;
  /** 下载某条搜索结果并转换为 MP3（无 ffmpeg 时保留原格式）。 */
  downloadOnline(track: OnlineTrackRef, title: string): Promise<DownloadResult>;
  /** 内置工具状态（yt-dlp / ffmpeg）。 */
  toolsStatus(): Promise<ToolsStatus>;
  /** 安装 / 下载内置工具，完成后返回最新状态。 */
  installTool(tool: ToolName): Promise<ToolInstallResult>;
  onToolProgress(callback: (progress: ToolProgress) => void): void;
  /** 当前登录用户；未登录返回 null。 */
  authCurrent(): Promise<AuthUser | null>;
  authSignUp(email: string, password: string, name: string): Promise<AuthResult>;
  authSignIn(email: string, password: string): Promise<AuthResult>;
  authSignOut(): Promise<void>;
  /** 当前环境可用的第三方登录。 */
  authProviders(): Promise<OAuthProviders>;
  /** 使用 Google / GitHub 登录（需配置对应的 OAuth Client ID）。 */
  authOAuth(provider: "google" | "github"): Promise<AuthResult>;
  onDeviceCode(callback: (info: DeviceCodeInfo) => void): void;
  /** 应用设置。 */
  getSettings(): Promise<AppSettings>;
  saveSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  /** 用系统浏览器打开 http(s) 链接。 */
  openExternal(url: string): Promise<void>;
  /** 打开配置目录。 */
  openConfigDir(): Promise<void>;
  /** 识曲：传入 16kHz / 16bit / 单声道 PCM。 */
  recognizeAudio(pcm: ArrayBuffer): Promise<RecognitionResult>;
  describePaths(paths: string[]): Promise<OpenResult>;
  pathForFile(file: File): string;
  log(level: LogLevel, event: string, detail: string): void;
  onMenuAction(callback: (action: MenuAction) => void): void;
  /** 启动时通过命令行 / 「打开方式」传入的音频文件。 */
  onOpenRequested(callback: (result: OpenResult) => void): void;
  logPath(): Promise<string>;
  loadState(): Promise<SavedState | null>;
  saveState(state: SavedState): void;
}
