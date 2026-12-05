/**
 * 视图层（MVC 中的 V）—— 只负责把状态渲染到界面，不包含业务逻辑。
 * 所有控件都通过 id 查询，按钮的启用状态完全由模型状态决定。
 */
import type { PlayerStatus, RepeatMode, Track } from "../../shared/types";
import { formatTime, type ModelSnapshot } from "../model/playerModel";

const STATUS_TEXT: Record<PlayerStatus, string> = {
  idle: "空闲",
  stopped: "停止",
  playing: "播放中",
  paused: "暂停",
};

const REPEAT_TEXT: Record<RepeatMode, { icon: string; label: string }> = {
  off: { icon: "➡", label: "顺序播放" },
  one: { icon: "🔂", label: "单曲循环" },
  all: { icon: "🔁", label: "列表循环" },
};

function byId<T extends Element>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`界面缺少元素：#${id}`);
  return node as unknown as T;
}

export type ToastKind = "info" | "ok" | "error";

export class PlayerView {
  readonly audio = byId<HTMLAudioElement>("audio");

  readonly #list = byId<HTMLUListElement>("playlist");
  readonly #empty = byId<HTMLParagraphElement>("empty-hint");
  readonly #count = byId<HTMLSpanElement>("track-count");
  readonly #statusPill = byId<HTMLSpanElement>("status-pill");
  readonly #nowName = byId<HTMLSpanElement>("now-name");
  readonly #nowFormat = byId<HTMLSpanElement>("now-format");
  readonly #nowTitle = byId<HTMLSpanElement>("now-title");
  readonly #nowSub = byId<HTMLSpanElement>("now-sub");
  readonly #cardNow = byId<HTMLSpanElement>("card-now");
  readonly #cardVolume = byId<HTMLParagraphElement>("card-volume");

  readonly #btnPlay = byId<HTMLButtonElement>("btn-play");
  readonly #btnPause = byId<HTMLButtonElement>("btn-pause");
  readonly #btnStop = byId<HTMLButtonElement>("btn-stop");
  readonly #btnPrev = byId<HTMLButtonElement>("btn-prev");
  readonly #btnNext = byId<HTMLButtonElement>("btn-next");
  readonly #btnClear = byId<HTMLButtonElement>("btn-clear");
  readonly #btnMute = byId<HTMLButtonElement>("btn-mute");
  readonly #btnRepeat = byId<HTMLButtonElement>("btn-repeat");

  readonly #downloadModal = byId<HTMLDivElement>("download-modal");
  readonly #downloadUrl = byId<HTMLInputElement>("download-url");
  readonly #downloadStatus = byId<HTMLParagraphElement>("download-status");
  readonly #btnDownloadConfirm = byId<HTMLButtonElement>("btn-download-confirm");

  readonly progress = byId<HTMLInputElement>("progress");
  readonly volume = byId<HTMLInputElement>("volume");
  readonly #timeCurrent = byId<HTMLSpanElement>("time-current");
  readonly #timeTotal = byId<HTMLSpanElement>("time-total");
  readonly #volumeValue = byId<HTMLSpanElement>("volume-value");

  readonly #toast = byId<HTMLDivElement>("toast");
  readonly #dropOverlay = byId<HTMLDivElement>("drop-overlay");

  #seeking = false;
  #listSignature = "";
  #toastTimer: ReturnType<typeof setTimeout> | null = null;

  get isSeeking(): boolean {
    return this.#seeking;
  }

  /** 用户正在拖动进度条时，暂停用播放位置覆盖进度。 */
  setSeeking(seeking: boolean): void {
    this.#seeking = seeking;
    this.progress.classList.toggle("is-seeking", seeking);
  }

  /** 拖动进度条时预览时间标签。 */
  previewTime(seconds: number, duration: number): void {
    this.#timeCurrent.textContent = formatTime(seconds);
    this.#timeTotal.textContent = formatTime(duration);
  }

  setTime(currentTime: number, duration: number): void {
    if (this.#seeking) return;
    this.#timeCurrent.textContent = formatTime(currentTime);
    this.#timeTotal.textContent = formatTime(duration);

    if (duration > 0) {
      const ratio = Math.min(Math.max(currentTime / duration, 0), 1);
      this.progress.value = String(Math.round(ratio * 1000));
    } else {
      this.progress.value = "0";
    }
  }

  render(snapshot: ModelSnapshot): void {
    this.#renderList(snapshot.tracks, snapshot.currentIndex);
    this.#renderStatus(snapshot);

    const hasCurrent = snapshot.current !== null;
    const playing = snapshot.status === "playing";
    const paused = snapshot.status === "paused";
    const { length } = snapshot.tracks;

    this.#btnPlay.disabled = !hasCurrent || !(snapshot.status === "stopped" || paused);
    this.#btnPause.disabled = !playing;
    this.#btnStop.disabled = !(playing || paused);
    this.#btnPrev.disabled = !hasCurrent || snapshot.currentIndex <= 0;
    this.#btnNext.disabled = !hasCurrent || snapshot.currentIndex >= length - 1;
    this.#btnClear.disabled = length === 0;
    this.progress.disabled = !hasCurrent || !(playing || paused);

    this.volume.value = String(snapshot.volume);
    this.#volumeValue.textContent = String(snapshot.volume);
    this.#cardVolume.textContent = String(snapshot.volume);
    this.#btnMute.textContent = snapshot.muted || snapshot.volume === 0 ? "🔇" : "🔊";
    this.#btnMute.setAttribute("aria-label", snapshot.muted ? "取消静音" : "静音");

    const repeat = REPEAT_TEXT[snapshot.repeatMode];
    this.#btnRepeat.textContent = repeat.icon;
    this.#btnRepeat.dataset.mode = snapshot.repeatMode;
    this.#btnRepeat.title = `循环模式：${repeat.label}（点击切换）`;
    this.#btnRepeat.setAttribute("aria-label", `循环模式：${repeat.label}`);

    if (!this.#seeking) this.setTime(snapshot.currentTime, snapshot.duration);
  }

  showToast(message: string, kind: ToastKind = "info"): void {
    this.#toast.textContent = message;
    this.#toast.dataset.kind = kind;
    this.#toast.classList.add("is-visible");

    if (this.#toastTimer) clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => {
      this.#toast.classList.remove("is-visible");
    }, 2800);
  }

  get downloadUrl(): HTMLInputElement {
    return this.#downloadUrl;
  }

  get downloadDialogHidden(): boolean {
    return this.#downloadModal.hidden === true;
  }

  openDownloadDialog(): void {
    this.#downloadModal.hidden = false;
    this.#downloadUrl.focus();
    this.#downloadUrl.select();
  }

  closeDownloadDialog(): void {
    this.#downloadModal.hidden = true;
    this.setDownloadStatus("文件会保存到「下载/ADOPLAY」，不会覆盖同名文件。");
  }

  setDownloadBusy(busy: boolean): void {
    this.#btnDownloadConfirm.disabled = busy;
    this.#downloadUrl.disabled = busy;
    this.#btnDownloadConfirm.textContent = busy ? "下载中…" : "开始下载";
  }

  setDownloadStatus(text: string, kind: "" | "error" = ""): void {
    this.#downloadStatus.textContent = text;
    this.#downloadStatus.dataset.kind = kind;
  }

  setDropActive(active: boolean): void {
    this.#dropOverlay.classList.toggle("is-active", active);
  }

  #renderStatus(snapshot: ModelSnapshot): void {
    this.#statusPill.textContent = STATUS_TEXT[snapshot.status];
    this.#statusPill.dataset.status = snapshot.status;

    const current = snapshot.current;
    const name = current?.name ?? "未选择曲目";
    this.#nowName.textContent = name;
    this.#nowName.title = current?.path ?? "";
    this.#nowFormat.textContent = current?.format ?? "—";

    this.#nowTitle.textContent = name;
    this.#nowTitle.title = current?.path ?? "";
    this.#nowSub.textContent = current
      ? `${current.format} · ${STATUS_TEXT[snapshot.status]} · ${snapshot.currentIndex + 1}/${snapshot.tracks.length}`
      : "打开文件后开始播放";
    this.#cardNow.textContent = name;
    this.#cardNow.title = current?.path ?? "";
  }

  /** 只在列表内容或当前曲目变化时重建 DOM，避免滚动位置被重置。 */
  #renderList(tracks: readonly Track[], currentIndex: number): void {
    const signature = `${tracks.map((track) => track.path).join("|")}#${currentIndex}`;
    if (signature === this.#listSignature) return;
    this.#listSignature = signature;

    const items = tracks.map((track, index) => {
      const item = document.createElement("li");
      item.className = index === currentIndex ? "track is-current" : "track";
      item.dataset.index = String(index);
      item.title = `${track.path}\n双击播放`;

      const number = document.createElement("span");
      number.className = "track-index";
      number.textContent = String(index + 1).padStart(2, "0");

      const main = document.createElement("div");
      main.className = "track-main";

      const name = document.createElement("span");
      name.className = "track-name";
      name.textContent = track.name;

      const meta = document.createElement("span");
      meta.className = "track-meta";
      meta.textContent = `${track.format} · ${track.path}`;

      main.append(name, meta);

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "track-remove";
      remove.dataset.action = "remove";
      remove.textContent = "移除";
      remove.title = `从列表移除：${track.name}`;

      item.append(number, main, remove);
      return item;
    });

    this.#list.replaceChildren(...items);
    this.#empty.hidden = tracks.length > 0;
    this.#count.textContent = `${tracks.length} 首`;
  }
}
