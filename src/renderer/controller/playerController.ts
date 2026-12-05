/**
 * 控制器层（MVC 中的 C）—— 绑定界面事件，协调模型与视图。
 * 事件驱动：用户操作 → 事件 → 控制器 → 模型更新 → 视图刷新。
 */
import type { MenuAction, OpenResult, RepeatMode } from "../../shared/types";
import { log } from "../log";
import { setupMediaSession } from "../mediaSession";
import type { PlayerModel } from "../model/playerModel";
import type { PlayerView } from "../view/playerView";

export class PlayerController {
  #dragDepth = 0;
  /** 拖动进度条开始时所在的曲目，用于在拖动期间发生自动下一首时放弃跳转。 */
  #seekTrackIndex = -1;
  /** 保存播放列表与音量的防抖定时器。 */
  #saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** 播放中定期保存位置的时间戳。 */
  #lastAutoSave = 0;
  /** 启动恢复是否完成；命令行传入的文件要等恢复完成后再加入。 */
  #restorePromise: Promise<void> = Promise.resolve();

  constructor(
    private readonly model: PlayerModel,
    private readonly view: PlayerView,
  ) {
    this.#bindModel();
    this.#bindButtons();
    this.#bindPlaylist();
    this.#bindProgress();
    this.#bindVolume();
    this.#bindKeyboard();
    this.#bindDragAndDrop();
    this.#bindMenu();
    this.#bindOpenRequested();
    this.#bindPersistence();
    this.#bindDownload();
    this.#bindWindow();

    setupMediaSession(this.model);
    this.#restorePromise = this.#restoreState();
  }

  /** 打开文件对话框，把选中的曲目加入列表。 */
  async openFiles(): Promise<void> {
    try {
      const result = await window.adoplay.openFiles();
      this.#applyOpenResult(result);
    } catch (error) {
      log("ERROR", "打开文件失败", String(error));
      this.view.showToast("打开文件失败，请重试", "error");
    }
  }

  /** 打开文件夹对话框，递归加入其中的音频文件。 */
  async openFolder(): Promise<void> {
    try {
      const result = await window.adoplay.openFolder();
      this.#applyOpenResult(result);
    } catch (error) {
      log("ERROR", "打开文件夹失败", String(error));
      this.view.showToast("打开文件夹失败，请重试", "error");
    }
  }

  #bindModel(): void {
    this.model.on("change", () => {
      this.view.render(this.model.snapshot);
    });

    this.model.on("time", ({ currentTime, duration }) => {
      this.view.setTime(currentTime, duration);
      // 播放中每 5 秒保存一次位置，异常退出时最多丢失 5 秒。
      if (Date.now() - this.#lastAutoSave >= 5000) {
        this.#lastAutoSave = Date.now();
        this.#saveNow();
      }
    });

    this.model.on("error", (message) => {
      this.view.showToast(message, "error");
    });
  }

  #bindButtons(): void {
    this.#on("btn-open", "click", () => void this.openFiles());
    this.#on("btn-play", "click", () => void this.model.play());
    this.#on("btn-pause", "click", () => this.model.pause());
    this.#on("btn-stop", "click", () => this.model.stop());
    this.#on("btn-prev", "click", () => void this.model.prev());
    this.#on("btn-next", "click", () => void this.model.next());
    this.#on("btn-clear", "click", () => this.model.clear());
    this.#on("btn-mute", "click", () => this.model.toggleMute());
    this.#on("btn-repeat", "click", () => {
      this.model.cycleRepeat();
      const labels: Record<RepeatMode, string> = { off: "顺序播放", one: "单曲循环", all: "列表循环" };
      this.view.showToast(`循环模式：${labels[this.model.snapshot.repeatMode]}`, "info");
    });
  }

  #bindPlaylist(): void {
    const list = document.getElementById("playlist");
    if (!list) return;

    list.addEventListener("click", (event) => {
      const target = event.target as HTMLElement | null;
      const item = target?.closest<HTMLElement>("[data-index]");
      if (!item) return;

      const index = Number(item.dataset.index);
      if (!Number.isInteger(index)) return;

      if (target?.closest("[data-action='remove']")) {
        // 删除当前曲目时，模型会停止播放并释放句柄。
        this.model.removeAt(index);
        return;
      }

      if (item.classList.contains("is-current")) {
        void this.model.toggle();
      }
    });

    list.addEventListener("dblclick", (event) => {
      const item = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-index]");
      if (!item) return;
      const index = Number(item.dataset.index);
      if (Number.isInteger(index)) void this.model.playAt(index);
    });
  }

  #bindProgress(): void {
    const progress = this.view.progress;

    progress.addEventListener("input", () => {
      const snapshot = this.model.snapshot;
      if (snapshot.duration <= 0) return;

      this.#seekTrackIndex = snapshot.currentIndex;
      this.view.setSeeking(true);
      this.view.previewTime(
        (Number(progress.value) / 1000) * snapshot.duration,
        snapshot.duration,
      );
    });

    progress.addEventListener("change", () => {
      const snapshot = this.model.snapshot;
      this.view.setSeeking(false);

      // 拖动期间若曲目已经切换（例如拖到末尾触发自动下一首），放弃这次跳转。
      if (snapshot.currentIndex !== this.#seekTrackIndex) return;

      if (snapshot.duration > 0) {
        this.model.seek((Number(progress.value) / 1000) * snapshot.duration);
      }
    });
  }

  #bindVolume(): void {
    this.view.volume.addEventListener("input", () => {
      this.model.setVolume(Number(this.view.volume.value));
    });
  }

  #bindKeyboard(): void {
    window.addEventListener("keydown", (event) => {
      const typing = event.target instanceof HTMLElement && event.target.isContentEditable;

      if (typing) return;

      if (event.ctrlKey && event.key.toLowerCase() === "arrowright") {
        event.preventDefault();
        void this.model.next();
        return;
      }

      if (event.ctrlKey && event.key.toLowerCase() === "arrowleft") {
        event.preventDefault();
        void this.model.prev();
        return;
      }

      if (event.ctrlKey || event.altKey || event.metaKey) return;

      if (event.key === " " || event.code === "Space") {
        event.preventDefault();
        void this.model.toggle();
        return;
      }

      if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        this.model.toggleMute();
      }
    });
  }

  #bindDragAndDrop(): void {
    window.addEventListener("dragenter", (event) => {
      event.preventDefault();
      this.#dragDepth += 1;
      this.view.setDropActive(true);
    });

    window.addEventListener("dragover", (event) => {
      event.preventDefault();
    });

    window.addEventListener("dragleave", (event) => {
      event.preventDefault();
      this.#dragDepth = Math.max(0, this.#dragDepth - 1);
      if (this.#dragDepth === 0) this.view.setDropActive(false);
    });

    window.addEventListener("drop", (event) => {
      event.preventDefault();
      this.#dragDepth = 0;
      this.view.setDropActive(false);

      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;

      const paths = files
        .map((file) => {
          try {
            return window.adoplay.pathForFile(file);
          } catch {
            return "";
          }
        })
        .filter((path) => path.length > 0);

      if (paths.length === 0) {
        this.view.showToast("无法读取拖入的文件路径", "error");
        return;
      }

      void window.adoplay
        .describePaths(paths)
        .then((result) => this.#applyOpenResult(result))
        .catch((error: unknown) => {
          log("ERROR", "拖入文件失败", String(error));
          this.view.showToast("添加音频文件失败", "error");
        });
    });
  }

  #bindMenu(): void {
    window.adoplay.onMenuAction((action: MenuAction) => {
      switch (action) {
        case "open":
          void this.openFiles();
          break;
        case "open-folder":
          void this.openFolder();
          break;
        case "download":
          this.view.openDownloadDialog();
          break;
        case "toggle":
          void this.model.toggle();
          break;
        case "stop":
          this.model.stop();
          break;
        case "next":
          void this.model.next();
          break;
        case "prev":
          void this.model.prev();
          break;
        case "mute":
          this.model.toggleMute();
          break;
      }
    });
  }

  #bindOpenRequested(): void {
    window.adoplay.onOpenRequested((result) => {
      // 先等启动恢复完成，避免恢复把命令行传入的曲目清空。
      void this.#restorePromise.then(() => this.#applyOpenResult(result));
    });
  }

  /** 在线下载：弹窗、进度与完成后的加入列表。 */
  #bindDownload(): void {
    this.#on("btn-download", "click", () => this.view.openDownloadDialog());
    this.#on("btn-download-close", "click", () => this.view.closeDownloadDialog());
    this.#on("btn-download-confirm", "click", () => void this.downloadOnline());

    window.adoplay.onDownloadProgress((percent) => {
      this.view.setDownloadStatus(`正在下载… ${percent}%`);
    });

    this.view.downloadUrl.addEventListener("keydown", (event) => {
      if (event.key === "Enter") void this.downloadOnline();
    });

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !this.view.downloadDialogHidden) {
        this.view.closeDownloadDialog();
      }
    });
  }

  /** 从网址下载音频，完成后自动加入播放列表。 */
  async downloadOnline(): Promise<void> {
    const url = this.view.downloadUrl.value.trim();
    if (!url) {
      this.view.setDownloadStatus("请先粘贴音频链接", "error");
      return;
    }

    this.view.setDownloadBusy(true);
    this.view.setDownloadStatus("正在连接…");
    log("INFO", "开始下载", url);

    try {
      const result = await window.adoplay.downloadAudio(url);
      if (!result.ok) {
        this.view.setDownloadStatus(`下载失败：${result.error}`, "error");
        log("ERROR", "下载失败", result.error);
        return;
      }

      this.view.closeDownloadDialog();
      const added = this.model.addTracks([result.track]);
      this.view.showToast(
        added > 0 ? `已下载：${result.track.name}` : "该音频已经在播放列表中",
        "info",
      );
    } catch (error) {
      this.view.setDownloadStatus("下载失败，请检查网络后重试", "error");
      log("ERROR", "下载失败", String(error));
    } finally {
      this.view.setDownloadBusy(false);
    }
  }

  #bindPersistence(): void {
    this.model.on("change", () => this.#scheduleSave());
  }

  #bindWindow(): void {
    window.addEventListener("beforeunload", () => {
      this.#saveNow();
      this.model.release();
      log("INFO", "窗口关闭", "已释放音频资源");
    });
  }

  /** 启动时恢复上次的播放列表与音量（不自动播放）。 */
  async #restoreState(): Promise<void> {
    try {
      const saved = await window.adoplay.loadState();
      if (!saved) return;

      if (saved.tracks.length === 0) {
        this.model.restore([], -1, saved.volume, {});
        return;
      }

      // 若用户在恢复完成前已经打开了文件，则不覆盖当前列表，只恢复音量。
      if (this.model.snapshot.tracks.length > 0) {
        this.model.setVolume(saved.volume);
        log("INFO", "恢复播放列表", "已有打开的曲目，跳过列表恢复");
        return;
      }

      const result = await window.adoplay.describePaths(saved.tracks);
      if (result.rejected.length > 0) {
        log("WARN", "恢复播放列表", `${result.rejected.length} 个文件已不存在或不可播放`);
      }

      const lastPath = saved.tracks[saved.currentIndex] ?? "";
      const index = lastPath ? result.tracks.findIndex((track) => track.path === lastPath) : -1;
      this.model.restore(result.tracks, index, saved.volume, saved.positions);
    } catch (error) {
      log("ERROR", "恢复播放列表失败", String(error));
    }
  }

  /** 防抖保存，避免音量拖动时频繁写磁盘。 */
  #scheduleSave(): void {
    if (this.#saveTimer) clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.#saveNow(), 400);
  }

  #saveNow(): void {
    if (this.#saveTimer) {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = null;
    }

    const snapshot = this.model.snapshot;
    const positions: Record<string, number> = {};
    for (const track of snapshot.tracks) {
      const seconds = snapshot.positions.get(track.path);
      if (seconds && seconds > 0) positions[track.path] = Math.round(seconds * 10) / 10;
    }

    const detail = Object.entries(positions)
      .map(([path, seconds]) => `${path.split(/[\\/]/).pop() ?? path}=${seconds}s`)
      .join("，");

    log(
      "INFO",
      "保存状态",
      `${snapshot.tracks.length} 首，音量 ${snapshot.volume}，位置 ${detail || "无"}`,
    );
    window.adoplay.saveState({
      tracks: snapshot.tracks.map((track) => track.path),
      currentIndex: snapshot.currentIndex,
      volume: snapshot.volume,
      positions,
    });
  }

  /** 统一的打开 / 拖入结果处理：加入列表并提示被拒绝的文件。 */
  #applyOpenResult(result: OpenResult): void {
    const added = this.model.addTracks(result.tracks);

    if (result.rejected.length > 0) {
      const first = result.rejected[0];
      const reason = result.rejected.length === 1 ? first.reason : `共 ${result.rejected.length} 个文件被跳过`;
      this.view.showToast(`已跳过「${first.name}」：${reason}`, "error");
      log("WARN", "跳过文件", result.rejected.map((item) => `${item.name}（${item.reason}）`).join("，"));
    }

    if (added === 0 && result.tracks.length === 0 && result.rejected.length === 0) {
      log("INFO", "打开文件", "用户取消选择");
      return;
    }

    if (added === 0 && result.rejected.length === 0) {
      this.view.showToast("这些曲目已经在播放列表中了", "info");
      return;
    }

    if (added > 0 && result.rejected.length === 0) {
      this.view.showToast(`已添加 ${added} 首曲目`, "ok");
    }
  }

  #on(id: string, event: string, handler: () => void): void {
    document.getElementById(id)?.addEventListener(event, handler);
  }
}
