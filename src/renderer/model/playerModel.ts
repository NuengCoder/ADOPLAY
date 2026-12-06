/**
 * 模型层（MVC 中的 M）—— 播放状态机、播放列表与播放引擎的统一入口。
 * 视图与控制器都只通过这里的方法和事件与播放器交互。
 */
import type { PlayerStatus, RepeatMode, Track } from "../../shared/types";
import { AudioEngine } from "./audioEngine";
import { Playlist } from "./playlist";
import { PlayerStateMachine } from "./stateMachine";
import { log } from "../log";

export interface ModelSnapshot {
  status: PlayerStatus;
  tracks: readonly Track[];
  currentIndex: number;
  current: Track | null;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  repeatMode: RepeatMode;
  /** 每首曲目的最后播放位置（秒）。 */
  positions: ReadonlyMap<string, number>;
}

export interface TimeSnapshot {
  currentTime: number;
  duration: number;
}

interface ListenerMap {
  change: Set<() => void>;
  time: Set<(time: TimeSnapshot) => void>;
  error: Set<(message: string) => void>;
}

export class PlayerModel {
  readonly playlist = new Playlist();
  readonly #machine = new PlayerStateMachine();
  readonly #engine: AudioEngine;
  readonly #listeners: ListenerMap = { change: new Set(), time: new Set(), error: new Set() };

  #duration = 0;
  #currentTime = 0;
  #lastError = "";
  /** 每首曲目记住的播放位置（秒），切换曲目与重启后恢复。 */
  #positions = new Map<string, number>();
  /** 加载曲目后待应用的位置，等元数据就绪再定位。 */
  #pendingSeek = 0;
  /** 默认普通模式：播完当前曲目就停，不会自动切歌。 */
  #repeatMode: RepeatMode = "normal";

  constructor(audio: HTMLAudioElement) {
    this.#engine = new AudioEngine(audio, {
      onTimeUpdate: (current, duration) => {
        if (this.#applyPendingSeek(duration)) return;
        this.#currentTime = current;
        if (duration > 0) this.#duration = duration;
        this.#rememberPosition(current);
        this.#emitTime(current, this.#duration);
      },
      onDurationChange: (duration) => {
        this.#duration = duration;
        if (this.#applyPendingSeek(duration)) return;
        this.#emitTime(this.#currentTime, this.#duration);
      },
      onEnded: () => this.#handleEnded(),
      onError: (message) => this.#handleError(message),
    });
  }

  get status(): PlayerStatus {
    return this.#machine.status;
  }

  get lastError(): string {
    return this.#lastError;
  }

  get snapshot(): ModelSnapshot {
    return {
      status: this.#machine.status,
      tracks: this.playlist.tracks,
      currentIndex: this.playlist.currentIndex,
      current: this.playlist.current,
      currentTime: this.#currentTime,
      duration: this.#duration,
      volume: Math.round(this.#engine.volume * 100),
      muted: this.#engine.muted,
      repeatMode: this.#repeatMode,
      positions: this.#positions,
    };
  }

  on<K extends keyof ListenerMap>(event: K, listener: ListenerMap[K] extends Set<infer F> ? F : never): () => void {
    (this.#listeners[event] as Set<unknown>).add(listener);
    return () => {
      (this.#listeners[event] as Set<unknown>).delete(listener);
    };
  }

  /** 添加曲目；列表原本为空时自动加载第一首（空闲 → 停止）。 */
  addTracks(tracks: readonly Track[]): number {
    const oldLength = this.playlist.length;
    const added = this.playlist.add(tracks);
    if (added === 0) {
      this.#emitChange();
      return 0;
    }

    log("INFO", "添加曲目", `${added} 首，列表共 ${this.playlist.length} 首`);

    if (oldLength === 0 && this.playlist.currentIndex === -1) {
      this.#loadIndex(0);
    } else {
      this.#emitChange();
    }

    return added;
  }

  /**
   * 恢复上次启动时的播放列表、音量与每首的位置。
   * 只加载当前曲目并定位到上次位置，不自动播放；没有选中曲目时保持空闲。
   */
  restore(
    tracks: readonly Track[],
    currentIndex: number,
    volume: number,
    positions: Record<string, number>,
  ): void {
    this.playlist.clear();
    this.#machine.reset();
    this.#engine.release();
    this.#engine.setVolume(volume / 100);
    this.#currentTime = 0;
    this.#duration = 0;
    this.#pendingSeek = 0;
    this.#positions.clear();

    for (const [path, seconds] of Object.entries(positions)) {
      if (Number.isFinite(seconds) && seconds > 0) this.#positions.set(path, seconds);
    }

    const added = this.playlist.add(tracks);
    if (added > 0) {
      log("INFO", "恢复播放列表", `${added} 首，音量 ${Math.round(this.#engine.volume * 100)}`);
    }

    if (currentIndex >= 0 && currentIndex < this.playlist.length) {
      this.#loadIndex(currentIndex);
      return;
    }

    this.#emitChange();
  }

  /** 播放 / 暂停切换（对应空格键与菜单）。 */
  async toggle(): Promise<void> {
    if (this.#machine.status === "playing") {
      this.pause();
      return;
    }
    await this.play();
  }

  async play(): Promise<void> {
    const status = this.#machine.status;
    if (status === "idle") {
      this.#handleError("播放列表为空，请先打开音频文件");
      return;
    }
    if (status === "playing") return; // 状态机保证不会重复播放
    if (!this.playlist.current) {
      this.#handleError("没有可播放的曲目");
      return;
    }

    try {
      const result = this.#machine.transition("play");
      if (!result.changed) return;
      await this.#engine.play();
      log("INFO", "播放", this.playlist.current.name);
    } catch {
      this.#handleError("播放失败，音频设备可能被占用");
      return;
    }

    this.#emitChange();
  }

  pause(): void {
    const result = this.#machine.transition("pause");
    if (!result.changed) return;
    this.#engine.pause();
    log("INFO", "暂停", this.playlist.current?.name ?? "");
    this.#emitChange();
  }

  stop(): void {
    const result = this.#machine.transition("stop");
    if (!result.changed) return;
    this.#engine.stop();
    this.#currentTime = 0;
    this.#pendingSeek = 0;
    // 主动停止表示要从头开始，清除这首记住的位置。
    const path = this.playlist.current?.path;
    if (path) this.#positions.delete(path);
    log("INFO", "停止", this.playlist.current?.name ?? "");
    this.#emitChange();
  }

  /** 选中并播放指定索引的曲目（单击列表项）。 */
  async playAt(index: number): Promise<void> {
    const track = this.playlist.select(index);
    if (!track) return;
    this.#loadIndex(index);
    await this.play();
  }

  /** 播放下一首；若不是播放中则只切换不自动播放。 */
  async next(): Promise<void> {
    if (!this.playlist.hasNext()) {
      log("WARN", "下一首", "已经是列表末尾");
      return;
    }
    const wasPlaying = this.#machine.status === "playing";
    this.playlist.selectNext();
    this.#loadIndex(this.playlist.currentIndex);

    if (wasPlaying) await this.play();
  }

  async prev(): Promise<void> {
    if (!this.playlist.hasPrev()) {
      log("WARN", "上一首", "已经是列表开头");
      return;
    }
    const wasPlaying = this.#machine.status === "playing";
    this.playlist.selectPrev();
    this.#loadIndex(this.playlist.currentIndex);

    if (wasPlaying) await this.play();
  }

  /** 删除列表项；删除正在播放/暂停的曲目时停止播放并释放音频句柄。 */
  removeAt(index: number): void {
    const { removed, removedCurrent } = this.playlist.removeAt(index);
    if (!removed) return;

    this.#positions.delete(removed.path);

    if (removedCurrent) {
      this.#engine.release();
      this.#machine.transition("stop");
      this.#currentTime = 0;
      this.#duration = 0;
      this.#pendingSeek = 0;
      log("INFO", "删除当前曲目", `${removed.name}，播放已停止`);
    } else {
      log("INFO", "删除曲目", removed.name);
    }

    this.#emitChange();
  }

  /** 清空列表并释放资源，回到空闲状态。 */
  clear(): void {
    if (this.playlist.length === 0) return;
    this.#engine.release();
    this.playlist.clear();
    this.#machine.reset();
    this.#currentTime = 0;
    this.#duration = 0;
    this.#pendingSeek = 0;
    this.#positions.clear();
    log("INFO", "清空列表", "播放器回到空闲状态");
    this.#emitChange();
  }

  seek(seconds: number): void {
    if (this.#machine.status !== "playing" && this.#machine.status !== "paused") return;
    this.#pendingSeek = 0;
    this.#engine.seek(seconds);
    this.#currentTime = this.#engine.currentTime;
    this.#rememberPosition(this.#currentTime);
    this.#emitTime(this.#currentTime, this.#duration);
    log("INFO", "进度跳转", `${formatTime(this.#currentTime)} / ${formatTime(this.#duration)}`);
  }

  /** 播放模式按「普通模式 → 单曲循环 → 列表循环」循环切换。 */
  cycleRepeat(): void {
    const next: Record<RepeatMode, RepeatMode> = { normal: "one", one: "all", all: "normal" };
    this.#repeatMode = next[this.#repeatMode];
    log("INFO", "播放模式", REPEAT_LABELS[this.#repeatMode]);
    this.#emitChange();
  }

  setVolume(percent: number): void {
    const value = Math.min(Math.max(Math.round(percent), 0), 100);
    this.#engine.setVolume(value / 100);
    this.#emitChange();
  }

  toggleMute(): void {
    this.#engine.setMuted(!this.#engine.muted);
    log("INFO", this.#engine.muted ? "静音" : "取消静音", "");
    this.#emitChange();
  }

  /** 关闭窗口前释放资源，避免音频句柄泄漏。 */
  release(): void {
    this.#engine.release();
  }

  #loadIndex(index: number): void {
    const track = this.playlist.select(index);
    if (!track) return;

    this.#machine.transition("open");
    this.#loadAudio(track);
    log("INFO", "打开文件", `${track.path}（${track.format}）`);
    this.#emitChange();
  }

  /** 加载音频并准备定位到这首上次的位置（元数据就绪后再跳）。 */
  #loadAudio(track: Track): void {
    this.#engine.load(track.url);
    const saved = this.#positions.get(track.path) ?? 0;
    this.#pendingSeek = saved > 0 ? saved : 0;
    this.#currentTime = this.#pendingSeek;
    this.#duration = 0;
  }

  /** 元数据就绪后应用待定位位置；返回 true 表示已经处理过这次时间事件。 */
  #applyPendingSeek(duration: number): boolean {
    if (this.#pendingSeek <= 0) return false;
    if (duration <= 0) return true;

    const target = Math.min(this.#pendingSeek, Math.max(duration - 0.1, 0));
    this.#pendingSeek = 0;
    this.#engine.seek(target);
    this.#currentTime = target;
    this.#rememberPosition(target);
    this.#emitTime(target, duration);
    return true;
  }

  /** 记住当前曲目的播放位置；接近开头时不记录。 */
  #rememberPosition(seconds: number): void {
    const path = this.playlist.current?.path;
    if (!path) return;

    if (!Number.isFinite(seconds) || seconds <= 0.5) {
      this.#positions.delete(path);
      return;
    }

    this.#positions.set(path, Math.round(seconds * 10) / 10);
  }

  #handleEnded(): void {
    // 播放完毕的曲目下次从开头开始。
    const endedPath = this.playlist.current?.path;
    if (endedPath) this.#positions.delete(endedPath);
    this.#pendingSeek = 0;

    // 单曲循环：从头再播同一首。
    if (this.#repeatMode === "one" && this.playlist.current) {
      this.#machine.transition("ended", { hasNext: true });
      this.#engine.seek(0);
      this.#currentTime = 0;
      log("INFO", "单曲循环", this.playlist.current.name);
      void this.#engine.play().catch(() => this.#handleError("播放失败，音频设备可能被占用"));
      this.#emitChange();
      return;
    }

    // 列表循环：自动下一首，到末尾回到第一首。
    if (this.#repeatMode === "all" && this.playlist.length > 0) {
      const hasNext = this.playlist.hasNext();
      this.#machine.transition("ended", { hasNext: true });

      if (hasNext) this.playlist.selectNext();
      else this.playlist.select(0);

      const track = this.playlist.current;
      if (!track) return;
      // 循环切歌时从开头播放，不带上次记住的位置。
      this.#positions.delete(track.path);
      this.#loadAudio(track);
      log("INFO", hasNext ? "自动下一首" : "列表循环", track.name);
      void this.#engine.play().catch(() => this.#handleError("播放下一首失败"));
      this.#emitChange();
      return;
    }

    // 普通模式（默认）：播完就停，停留在当前曲目，再次播放从头开始。
    this.#machine.transition("ended", { hasNext: false });
    this.#engine.stop();
    this.#currentTime = 0;
    log("INFO", "播放结束", "普通模式：停留在当前曲目，不自动切歌");
    this.#emitChange();
  }

  #handleError(message: string): void {
    this.#lastError = message;
    this.#machine.transition("error");
    this.#engine.pause();
    this.#currentTime = 0;
    log("ERROR", "播放异常", message);
    for (const listener of this.#listeners.error) listener(message);
    this.#emitChange();
  }

  #emitChange(): void {
    for (const listener of this.#listeners.change) listener();
  }

  #emitTime(currentTime: number, duration: number): void {
    for (const listener of this.#listeners.time) listener({ currentTime, duration });
  }
}

/** 播放模式的中文名称，视图与控制器共用。 */
export const REPEAT_LABELS: Record<RepeatMode, string> = {
  normal: "普通模式",
  one: "单曲循环",
  all: "列表循环",
};

/** 秒数 → mm:ss。 */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}
