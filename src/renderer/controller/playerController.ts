/**
 * 控制器层（MVC 中的 C）—— 绑定界面事件，协调模型与视图。
 * 事件驱动：用户操作 → 事件 → 控制器 → 模型更新 → 视图刷新。
 */
import type { MenuAction, OpenResult } from "../../shared/types";
import { log } from "../log";
import type { PlayerModel } from "../model/playerModel";
import type { PlayerView } from "../view/playerView";

export class PlayerController {
  #dragDepth = 0;
  /** 拖动进度条开始时所在的曲目，用于在拖动期间发生自动下一首时放弃跳转。 */
  #seekTrackIndex = -1;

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
    this.#bindWindow();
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

  #bindModel(): void {
    this.model.on("change", () => {
      this.view.render(this.model.snapshot);
    });

    this.model.on("time", ({ currentTime, duration }) => {
      this.view.setTime(currentTime, duration);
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
    window.adoplay.onOpenRequested((result) => this.#applyOpenResult(result));
  }

  #bindWindow(): void {
    window.addEventListener("beforeunload", () => {
      this.model.release();
      log("INFO", "窗口关闭", "已释放音频资源");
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
