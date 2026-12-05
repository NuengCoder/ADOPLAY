/** 主进程与渲染进程共享的数据契约。 */

/** 播放器状态机：空闲 / 停止 / 播放中 / 暂停。 */
export type PlayerStatus = "idle" | "stopped" | "playing" | "paused";

/** 状态机事件。 */
export type PlayerEvent = "open" | "play" | "pause" | "stop" | "ended" | "error";

/** 循环模式：顺序播放 / 单曲循环 / 列表循环。 */
export type RepeatMode = "off" | "one" | "all";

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
  downloadAudio(url: string): Promise<DownloadResult>;
  onDownloadProgress(callback: (percent: number) => void): void;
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
