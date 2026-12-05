/**
 * 播放引擎 —— 对 HTMLAudioElement 的一层薄封装。
 * 只负责「加载 / 播放 / 暂停 / 定位 / 音量 / 释放」，不管理状态机与列表。
 */
export interface AudioEngineHandlers {
  onTimeUpdate?: (current: number, duration: number) => void;
  onDurationChange?: (duration: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

/** 把 HTMLMediaElement 的错误码翻译成中文提示。 */
const MEDIA_ERRORS: Record<number, string> = {
  1: "播放被中止",
  2: "网络错误，无法读取文件",
  3: "解码失败，文件可能已损坏或格式不支持",
  4: "音频格式不支持或文件不可播放",
};

export class AudioEngine {
  readonly #audio: HTMLAudioElement;
  readonly #handlers: AudioEngineHandlers;
  #loadedUrl = "";
  /** 上一次设置的音量（0-1），静音恢复时使用。 */
  #volume = 0.8;

  constructor(audio: HTMLAudioElement, handlers: AudioEngineHandlers = {}) {
    this.#audio = audio;
    this.#handlers = handlers;

    this.#audio.preload = "metadata";
    this.#audio.volume = this.#volume;

    this.#audio.addEventListener("timeupdate", () => {
      this.#handlers.onTimeUpdate?.(this.currentTime, this.duration);
    });
    this.#audio.addEventListener("durationchange", () => {
      this.#handlers.onDurationChange?.(this.duration);
    });
    this.#audio.addEventListener("ended", () => {
      if (this.#audio.src) this.#handlers.onEnded?.();
    });
    this.#audio.addEventListener("error", () => {
      if (!this.#audio.src) return;
      const code = this.#audio.error?.code ?? 4;
      this.#handlers.onError?.(MEDIA_ERRORS[code] ?? "未知的播放错误");
    });
  }

  get url(): string {
    return this.#loadedUrl;
  }

  get currentTime(): number {
    return Number.isFinite(this.#audio.currentTime) ? this.#audio.currentTime : 0;
  }

  get duration(): number {
    const value = this.#audio.duration;
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  get paused(): boolean {
    return this.#audio.paused;
  }

  get muted(): boolean {
    return this.#audio.muted;
  }

  get volume(): number {
    return this.#volume;
  }

  /** 加载新的音频地址；切换曲目时会释放上一首的状态。 */
  load(url: string): void {
    this.#audio.pause();
    this.#loadedUrl = url;
    this.#audio.src = url;
    this.#audio.currentTime = 0;
    this.#audio.load();
  }

  async play(): Promise<void> {
    if (!this.#loadedUrl) return;
    await this.#audio.play();
  }

  pause(): void {
    this.#audio.pause();
  }

  /** 停止播放并把位置归零（音频句柄保留，便于再次播放）。 */
  stop(): void {
    this.#audio.pause();
    this.#audio.currentTime = 0;
  }

  seek(seconds: number): void {
    if (this.duration <= 0) return;
    const target = Math.min(Math.max(seconds, 0), this.duration);
    try {
      this.#audio.currentTime = target;
    } catch {
      // 元数据尚未就绪时定位会抛错，忽略即可。
    }
  }

  setVolume(volume: number): void {
    const clamped = Math.min(Math.max(volume, 0), 1);
    this.#volume = clamped;
    this.#audio.volume = clamped;
    if (clamped > 0) this.#audio.muted = false;
  }

  setMuted(muted: boolean): void {
    this.#audio.muted = muted;
  }

  /** 释放音频资源（切换曲目、关闭窗口时调用）。 */
  release(): void {
    this.#audio.pause();
    this.#audio.removeAttribute("src");
    this.#audio.load();
    this.#loadedUrl = "";
  }
}
