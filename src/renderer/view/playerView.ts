/**
 * 视图层（MVC 中的 V）—— 只负责把状态渲染到界面，不包含业务逻辑。
 * 所有控件都通过 id 查询，按钮的启用状态完全由模型状态决定。
 */
import type {
  AppLanguage,
  AppSettings,
  AuthUser,
  DeviceCodeInfo,
  OAuthProviders,
  OnlineProvider,
  OnlineTrack,
  PlayerStatus,
  RecognitionResult,
  RepeatMode,
  ToolInfo,
  ToolProgress,
  ToolSource,
  ToolsStatus,
  Track,
} from "../../shared/types";
import { formatTime, REPEAT_LABELS, type ModelSnapshot } from "../model/playerModel";
import { t, translateMessage } from "../i18n";

const PROVIDER_LABEL: Record<OnlineProvider, string> = {
  youtube: "YouTube",
  bilibili: "Bilibili",
  soundcloud: "SoundCloud",
};

const TOOL_SOURCE_LABEL: Record<ToolSource, string> = {
  bundled: "内置",
  downloaded: "已下载",
  system: "系统",
};

const AUTH_PROVIDER_LABEL: Record<AuthUser["provider"], string> = {
  email: "邮箱账号",
  google: "Google 账号",
  github: "GitHub 账号",
};

export type AuthMode = "signin" | "signup";

const STATUS_TEXT: Record<PlayerStatus, string> = {
  idle: "空闲",
  stopped: "停止",
  playing: "播放中",
  paused: "暂停",
};

const REPEAT_TEXT: Record<RepeatMode, { icon: string; label: string }> = {
  normal: { icon: "➡", label: REPEAT_LABELS.normal },
  one: { icon: "🔂", label: REPEAT_LABELS.one },
  all: { icon: "🔁", label: REPEAT_LABELS.all },
};

/** 左侧导航对应的页面。 */
export type ViewName = "dashboard" | "library" | "playlist" | "online" | "recognize" | "settings";

const VIEW_META: Record<ViewName, { eyebrow: string; title: string }> = {
  dashboard: { eyebrow: "概览", title: "仪表盘" },
  library: { eyebrow: "曲库", title: "本地曲库" },
  playlist: { eyebrow: "队列", title: "播放列表" },
  online: { eyebrow: "在线", title: "在线下载" },
  recognize: { eyebrow: "识曲", title: "识曲" },
  settings: { eyebrow: "设置", title: "设置" },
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

  // 本地曲库
  readonly #libraryList = byId<HTMLUListElement>("library-list");
  readonly #libraryEmpty = byId<HTMLParagraphElement>("library-empty");
  readonly #libraryCount = byId<HTMLSpanElement>("library-count");

  // 播放列表页
  readonly #playlistView = byId<HTMLUListElement>("playlist-view");
  readonly #playlistViewEmpty = byId<HTMLParagraphElement>("playlist-view-empty");
  readonly #playlistViewCount = byId<HTMLSpanElement>("playlist-view-count");
  readonly #btnPlaylistClear = byId<HTMLButtonElement>("btn-playlist-clear");

  // 页面切换
  readonly #viewTitle = byId<HTMLHeadingElement>("view-title");
  readonly #viewEyebrow = byId<HTMLParagraphElement>("view-eyebrow");
  readonly #views = Array.from(document.querySelectorAll<HTMLElement>(".view"));
  readonly #navItems = Array.from(document.querySelectorAll<HTMLElement>(".nav-item[data-view]"));

  // 在线下载
  readonly onlineQuery = byId<HTMLInputElement>("online-query");
  readonly onlineProvider = byId<HTMLSelectElement>("online-provider");
  readonly #onlineStatus = byId<HTMLParagraphElement>("online-status");
  readonly #onlineResults = byId<HTMLUListElement>("online-results");
  readonly #onlineEmpty = byId<HTMLParagraphElement>("online-empty");
  readonly #toolYtdlp = byId<HTMLSpanElement>("tool-ytdlp");
  readonly #toolFfmpeg = byId<HTMLSpanElement>("tool-ffmpeg");
  readonly #toolProgress = byId<HTMLParagraphElement>("tool-progress");
  readonly #btnInstallYtdlp = byId<HTMLButtonElement>("btn-install-ytdlp");
  readonly #btnInstallFfmpeg = byId<HTMLButtonElement>("btn-install-ffmpeg");

  // 账号
  readonly #btnAuth = byId<HTMLButtonElement>("btn-auth");
  readonly #accountUser = byId<HTMLDivElement>("account-user");
  readonly #accountAvatar = byId<HTMLSpanElement>("account-avatar");
  readonly #accountName = byId<HTMLElement>("account-name");
  readonly #accountProvider = byId<HTMLElement>("account-provider");
  readonly #authModal = byId<HTMLDivElement>("auth-modal");
  readonly #authTitle = byId<HTMLHeadingElement>("auth-title");
  readonly #authName = byId<HTMLInputElement>("auth-name");
  readonly #authEmail = byId<HTMLInputElement>("auth-email");
  readonly #authPassword = byId<HTMLInputElement>("auth-password");
  readonly #authStatus = byId<HTMLParagraphElement>("auth-status");
  readonly #authSubmit = byId<HTMLButtonElement>("auth-submit");
  readonly #authTabSignin = byId<HTMLButtonElement>("auth-tab-signin");
  readonly #authTabSignup = byId<HTMLButtonElement>("auth-tab-signup");
  readonly #authGoogle = byId<HTMLButtonElement>("auth-google");
  readonly #authGithub = byId<HTMLButtonElement>("auth-github");
  readonly #authHint = byId<HTMLParagraphElement>("auth-hint");

  // 识曲
  readonly #btnRecognize = byId<HTMLButtonElement>("btn-recognize");
  readonly #recognizeTitle = byId<HTMLHeadingElement>("recognize-title");
  readonly #recognizeStatus = byId<HTMLParagraphElement>("recognize-status");
  readonly #recognizeResult = byId<HTMLDivElement>("recognize-result");
  readonly #recognizeCover = byId<HTMLImageElement>("recognize-cover");
  readonly #recognizeSong = byId<HTMLElement>("recognize-song");
  readonly #recognizeArtist = byId<HTMLElement>("recognize-artist");
  readonly #recognizeMeta = byId<HTMLElement>("recognize-meta");
  readonly #btnRecognizeYoutube = byId<HTMLButtonElement>("btn-recognize-youtube");
  readonly #btnRecognizeSoundcloud = byId<HTMLButtonElement>("btn-recognize-soundcloud");
  readonly #btnRecognizeOpen = byId<HTMLButtonElement>("btn-recognize-open");
  readonly #recognizeProviders = byId<HTMLDivElement>("recognize-providers");

  // 设置
  readonly #settingLanguage = byId<HTMLSelectElement>("setting-language");
  readonly #settingProvider = byId<HTMLSelectElement>("setting-provider");
  readonly #settingsStatus = byId<HTMLParagraphElement>("settings-status");
  #recognizedUrl = "";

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
  #view: ViewName = "dashboard";
  #libraryFilterText = "";
  #authMode: AuthMode = "signin";
  #toolBusy = false;
  #toastTimer: ReturnType<typeof setTimeout> | null = null;

  get isSeeking(): boolean {
    return this.#seeking;
  }

  get currentView(): ViewName {
    return this.#view;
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

  /** 切换左侧导航页面。 */
  setView(view: ViewName): void {
    this.#view = view;
    const meta = VIEW_META[view];

    for (const section of this.#views) {
      section.hidden = section.dataset.view !== view;
    }

    for (const item of this.#navItems) {
      const active = item.dataset.view === view;
      item.classList.toggle("is-active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }

    this.#viewTitle.textContent = t(meta.title);
    this.#viewEyebrow.textContent = t(meta.eyebrow);
  }

  /** 本地曲库的关键词过滤。 */
  setLibraryFilter(text: string): void {
    this.#libraryFilterText = text;
    // 过滤条件变化后需要重绘列表：清空缓存签名。
    this.#libraryList.dataset.signature = "";
  }

  render(snapshot: ModelSnapshot): void {
    this.#renderList(this.#list, this.#empty, snapshot, {
      removable: true,
      filter: "",
      count: this.#count,
      emptyText: "还没有曲目",
    });
    this.#renderList(this.#libraryList, this.#libraryEmpty, snapshot, {
      removable: true,
      filter: this.#libraryFilterText,
      count: this.#libraryCount,
      emptyText: "曲库为空",
    });
    this.#renderList(this.#playlistView, this.#playlistViewEmpty, snapshot, {
      removable: true,
      filter: "",
      count: this.#playlistViewCount,
      emptyText: "播放列表为空",
    });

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
    this.#btnPlaylistClear.disabled = length === 0;
    this.progress.disabled = !hasCurrent || !(playing || paused);

    this.volume.value = String(snapshot.volume);
    this.#volumeValue.textContent = String(snapshot.volume);
    this.#cardVolume.textContent = String(snapshot.volume);
    this.#btnMute.textContent = snapshot.muted || snapshot.volume === 0 ? "🔇" : "🔊";
    this.#btnMute.setAttribute("aria-label", snapshot.muted ? "取消静音" : "静音");

    const repeat = REPEAT_TEXT[snapshot.repeatMode];
    this.#btnRepeat.textContent = repeat.icon;
    this.#btnRepeat.dataset.mode = snapshot.repeatMode;
    this.#btnRepeat.title = `播放模式：${repeat.label}（点击切换）`;
    this.#btnRepeat.setAttribute("aria-label", `播放模式：${repeat.label}`);

    if (!this.#seeking) this.setTime(snapshot.currentTime, snapshot.duration);
  }

  showToast(message: string, kind: ToastKind = "info"): void {
    this.#toast.textContent = translateMessage(message);
    this.#toast.dataset.kind = kind;
    this.#toast.classList.add("is-visible");

    if (this.#toastTimer) clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => {
      this.#toast.classList.remove("is-visible");
    }, 2800);
  }

  // ── 在线搜索 ──────────────────────────────────────────────

  setOnlineStatus(text: string, kind: "" | "error" | "ok" = ""): void {
    this.#onlineStatus.textContent = translateMessage(text);
    this.#onlineStatus.dataset.kind = kind;
  }

  setOnlineBusy(busy: boolean): void {
    const button = document.getElementById("btn-online-search") as HTMLButtonElement | null;
    if (button) {
      button.disabled = busy;
      button.textContent = busy ? t("搜索中…") : t("搜索");
    }
    this.onlineQuery.disabled = busy;
  }

  /** 更新 yt-dlp / ffmpeg 的状态与安装按钮。 */
  setToolsStatus(status: ToolsStatus): void {
    const apply = (
      chip: HTMLElement,
      button: HTMLButtonElement,
      info: ToolInfo,
      label: string,
    ): void => {
      if (info.installed) {
        const source = info.source ? TOOL_SOURCE_LABEL[info.source] ?? "可用" : "可用";
        chip.textContent = `${label}：${t(source)}`;
        chip.dataset.kind = "ok";
        button.textContent = t("已就绪");
        button.disabled = true;
      } else {
        chip.textContent = `${label}：${t("未安装")}`;
        chip.dataset.kind = "warn";
        button.textContent = label === "ffmpeg" ? t("下载") : t("安装");
        button.disabled = this.#toolBusy;
      }
    };

    apply(this.#toolYtdlp, this.#btnInstallYtdlp, status.ytdlp, "yt-dlp");
    apply(this.#toolFfmpeg, this.#btnInstallFfmpeg, status.ffmpeg, "ffmpeg");
  }

  /** 工具下载进度；传 null 隐藏进度行。 */
  setToolProgress(progress: ToolProgress | null): void {
    if (!progress) {
      this.#toolProgress.hidden = true;
      this.#toolProgress.textContent = "";
      return;
    }

    this.#toolBusy = true;
    this.#toolProgress.hidden = false;
    const label = progress.tool === "yt-dlp" ? "yt-dlp" : "ffmpeg";
    this.#toolProgress.textContent =
      progress.percent > 0
        ? `${t("正在下载")} ${label}… ${progress.percent}%`
        : `${t("正在下载")} ${label}…`;
    this.#btnInstallYtdlp.disabled = true;
    this.#btnInstallFfmpeg.disabled = true;
  }

  /** 工具下载结束（成功或失败）后恢复按钮。 */
  finishToolProgress(): void {
    this.#toolBusy = false;
    this.#toolProgress.hidden = true;
    this.#btnInstallYtdlp.disabled = false;
    this.#btnInstallFfmpeg.disabled = false;
  }

  renderOnlineResults(results: readonly OnlineTrack[]): void {
    const items = results.map((track) => {
      const item = document.createElement("li");
      item.className = "result";
      item.dataset.id = track.id;
      item.dataset.source = track.source;
      item.dataset.url = track.url;
      item.dataset.title = track.title;
      item.dataset.key = `${track.source}:${track.id}`;

      const thumb = document.createElement("img");
      thumb.className = "result-thumb";
      thumb.src = track.thumbnail;
      thumb.alt = "";
      thumb.loading = "lazy";
      thumb.referrerPolicy = "no-referrer";

      const main = document.createElement("div");
      main.className = "result-main";

      const title = document.createElement("span");
      title.className = "result-title";
      title.textContent = track.title;
      title.title = track.title;

      const meta = document.createElement("span");
      meta.className = "result-meta";
      meta.textContent = `${PROVIDER_LABEL[track.source]} · ${
        track.author || t("未知作者")
      } · ${track.duration || t("未知时长")}`;

      main.append(title, meta);

      const actions = document.createElement("div");
      actions.className = "result-actions";

      const preview = document.createElement("button");
      preview.type = "button";
      preview.className = "btn ghost result-btn";
      preview.dataset.preview = `${track.source}:${track.id}`;
      preview.textContent = "▶ 试听";
      preview.title = `试听：${track.title}`;

      const download = document.createElement("button");
      download.type = "button";
      download.className = "btn ghost result-btn";
      download.dataset.download = `${track.source}:${track.id}`;
      download.dataset.title = track.title;
      download.textContent = "下载";
      download.title = `下载并加入播放列表：${track.title}`;

      actions.append(preview, download);
      item.append(thumb, main, actions);
      return item;
    });

    this.#onlineResults.replaceChildren(...items);
    this.#onlineEmpty.hidden = results.length > 0;
  }

  /** 标记正在试听的结果，其余恢复为「试听」。 */
  setPreviewState(id: string | null): void {
    for (const button of this.#onlineResults.querySelectorAll<HTMLButtonElement>("[data-preview]")) {
      const active = button.dataset.preview === id;
      button.textContent = active ? "⏸ 暂停" : "▶ 试听";
      button.classList.toggle("is-playing", active);
    }
  }

  setResultBusy(id: string, busy: boolean): void {
    const button = this.#onlineResults.querySelector<HTMLButtonElement>(`[data-download="${id}"]`);
    if (!button) return;
    button.disabled = busy;
    button.textContent = busy ? "下载中…" : "下载";
  }

  // ── 账号 ──────────────────────────────────────────────────

  get authMode(): AuthMode {
    return this.#authMode;
  }

  get authDialogHidden(): boolean {
    return this.#authModal.hidden === true;
  }

  get authNameValue(): string {
    return this.#authName.value;
  }

  get authEmailValue(): string {
    return this.#authEmail.value;
  }

  get authPasswordValue(): string {
    return this.#authPassword.value;
  }

  /** 登录 / 未登录两种侧边栏状态。 */
  setUser(user: AuthUser | null): void {
    if (!user) {
      this.#btnAuth.hidden = false;
      this.#accountUser.hidden = true;
      return;
    }

    this.#btnAuth.hidden = true;
    this.#accountUser.hidden = false;
    this.#accountAvatar.textContent = (user.name || user.email).slice(0, 1).toUpperCase();
    this.#accountName.textContent = user.name;
    this.#accountName.title = user.name;
    this.#accountProvider.textContent = `${AUTH_PROVIDER_LABEL[user.provider]} · ${user.email}`;
    this.#accountProvider.title = user.email;
  }

  openAuthDialog(mode: AuthMode = "signin"): void {
    this.#authModal.hidden = false;
    this.#authName.value = "";
    this.#authEmail.value = "";
    this.#authPassword.value = "";
    this.setAuthStatus("");
    this.setAuthMode(mode);
    this.#authEmail.focus();
  }

  closeAuthDialog(): void {
    this.#authModal.hidden = true;
    this.setAuthStatus("");
  }

  setAuthMode(mode: AuthMode): void {
    this.#authMode = mode;
    const signup = mode === "signup";
    this.#authTitle.textContent = signup ? t("注册") : t("登录");
    this.#authSubmit.textContent = signup ? t("注册") : t("登录");
    this.#authName.hidden = !signup;
    this.#authPassword.autocomplete = signup ? "new-password" : "current-password";
    this.#authTabSignin.classList.toggle("is-active", !signup);
    this.#authTabSignup.classList.toggle("is-active", signup);
    this.setAuthStatus("");
  }

  setAuthStatus(text: string, kind: "" | "error" | "ok" = ""): void {
    this.#authStatus.textContent = translateMessage(text);
    this.#authStatus.dataset.kind = kind;
  }

  setAuthBusy(busy: boolean): void {
    this.#authSubmit.disabled = busy;
    this.#authName.disabled = busy;
    this.#authEmail.disabled = busy;
    this.#authPassword.disabled = busy;
    this.#authTabSignin.disabled = busy;
    this.#authTabSignup.disabled = busy;
    this.#authGoogle.disabled = busy;
    this.#authGithub.disabled = busy;
    this.#authSubmit.textContent = busy
      ? "请稍候…"
      : this.#authMode === "signup"
        ? "注册"
        : "登录";
  }

  /** 根据环境是否配置了 OAuth Client ID 来提示第三方登录；按钮始终可点，点击后给出说明。 */
  setOAuthProviders(providers: OAuthProviders): void {
    this.#authGoogle.disabled = false;
    this.#authGithub.disabled = false;
    this.#authGoogle.classList.toggle("is-unconfigured", !providers.google);
    this.#authGithub.classList.toggle("is-unconfigured", !providers.github);
    this.#authGoogle.title = providers.google
      ? "使用 Google 账号登录"
      : "未配置 ADOPLAY_GOOGLE_CLIENT_ID，点击查看说明";
    this.#authGithub.title = providers.github
      ? "使用 GitHub 账号登录"
      : "未配置 ADOPLAY_GITHUB_CLIENT_ID，点击查看说明";

    if (!providers.google && !providers.github) {
      this.#authHint.textContent =
        "Google / GitHub 登录由应用提供者配置；邮箱注册可直接使用。";
    } else if (!providers.google || !providers.github) {
      this.#authHint.textContent = "已配置一种第三方登录；另一种由应用提供者配置。";
    } else {
      this.#authHint.textContent = "第三方登录会在浏览器中完成，完成后自动回到 ADOPLAY。";
    }
  }

  /** GitHub 设备码：提示用户在浏览器里输入代码。 */
  setDeviceCode(info: DeviceCodeInfo): void {
    this.setAuthStatus(`请在浏览器中输入代码 ${info.userCode} 完成 GitHub 登录`, "ok");
  }

  // ── 识曲 ──────────────────────────────────────────────────

  setRecognizeBusy(busy: boolean, title?: string): void {
    this.#btnRecognize.disabled = busy;
    this.#btnRecognize.classList.toggle("is-listening", busy);
    if (title) this.#recognizeTitle.textContent = title;
  }

  setRecognizeStatus(text: string, kind: "" | "error" | "ok" = ""): void {
    this.#recognizeStatus.textContent = translateMessage(text);
    this.#recognizeStatus.dataset.kind = kind;
  }

  renderRecognition(result: RecognitionResult): void {
    if (!result.ok) {
      this.#recognizeResult.hidden = true;
      this.#recognizedUrl = "";
      this.#recognizeProviders.replaceChildren();
      this.setRecognizeStatus(t(result.error), "error");
      return;
    }

    this.#recognizedUrl = result.shazamUrl;
    this.#recognizeResult.hidden = false;
    this.#recognizeSong.textContent = result.title;
    this.#recognizeArtist.textContent = result.artist;
    this.#recognizeMeta.textContent = [result.album, result.year, result.genre]
      .filter(Boolean)
      .join(" · ");

    if (result.cover) {
      this.#recognizeCover.src = result.cover;
      this.#recognizeCover.hidden = false;
    } else {
      this.#recognizeCover.hidden = true;
    }

    this.#btnRecognizeYoutube.disabled = !result.title;
    this.#btnRecognizeSoundcloud.disabled = !result.title;
    this.#btnRecognizeOpen.disabled = !result.shazamUrl;

    this.#recognizeProviders.replaceChildren(
      ...result.providers.map((provider) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn ghost";
        button.textContent = provider.name;
        button.addEventListener("click", () => {
          void window.adoplay.openExternal(provider.url);
        });
        return button;
      }),
    );

    this.setRecognizeStatus(t("识别完成"), "ok");
  }

  get recognizedQuery(): string {
    return [this.#recognizeSong.textContent, this.#recognizeArtist.textContent]
      .filter((item) => item && item !== "—")
      .join(" ")
      .trim();
  }

  get recognizedShazamUrl(): string {
    return this.#recognizedUrl;
  }

  // ── 设置 ──────────────────────────────────────────────────

  get settingsDraft(): Pick<AppSettings, "language" | "defaultProvider"> {
    return {
      language: this.#settingLanguage.value as AppLanguage,
      defaultProvider: this.#settingProvider.value as OnlineProvider,
    };
  }

  setSettings(settings: AppSettings): void {
    this.#settingLanguage.value = settings.language;
    this.#settingProvider.value = settings.defaultProvider;
  }

  setSettingsStatus(text: string, kind: "" | "error" | "ok" = ""): void {
    this.#settingsStatus.textContent = text;
    this.#settingsStatus.dataset.kind = kind;
  }

  // ── 直接链接下载弹窗 ──────────────────────────────────────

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
    this.#downloadStatus.textContent = translateMessage(text);
    this.#downloadStatus.dataset.kind = kind;
  }

  setDropActive(active: boolean): void {
    this.#dropOverlay.classList.toggle("is-active", active);
  }

  #renderStatus(snapshot: ModelSnapshot): void {
    this.#statusPill.textContent = t(STATUS_TEXT[snapshot.status]);
    this.#statusPill.dataset.status = snapshot.status;

    const current = snapshot.current;
    const name = current?.name ?? t("未选择曲目");
    this.#nowName.textContent = name;
    this.#nowName.title = current?.path ?? "";
    this.#nowFormat.textContent = current?.format ?? "—";

    this.#nowTitle.textContent = name;
    this.#nowTitle.title = current?.path ?? "";
    this.#nowSub.textContent = current
      ? `${current.format} · ${t(STATUS_TEXT[snapshot.status])} · ${snapshot.currentIndex + 1}/${snapshot.tracks.length}`
      : t("打开文件后开始播放");
    this.#cardNow.textContent = name;
    this.#cardNow.title = current?.path ?? "";
  }

  /**
   * 渲染一份曲目列表；只在内容、当前曲目或过滤条件变化时重建 DOM，
   * 避免滚动位置被重置。列表项的 data-index 始终是曲目在模型中的真实索引。
   */
  #renderList(
    list: HTMLUListElement,
    empty: HTMLParagraphElement,
    snapshot: ModelSnapshot,
    options: { removable: boolean; filter: string; count: HTMLElement; emptyText: string },
  ): void {
    const needle = options.filter.trim().toLowerCase();
    const entries = snapshot.tracks
      .map((track, index) => ({ track, index }))
      .filter(
        ({ track }) =>
          !needle ||
          track.name.toLowerCase().includes(needle) ||
          track.path.toLowerCase().includes(needle),
      );

    const signature = `${entries.map((entry) => entry.track.path).join("|")}#${snapshot.currentIndex}#${options.removable}`;
    options.count.textContent = `${entries.length} ${t("首")}`;

    if (signature === list.dataset.signature) {
      empty.hidden = entries.length > 0;
      return;
    }
    list.dataset.signature = signature;

    const items = entries.map(({ track, index }) => this.#createTrackItem(track, index, snapshot.currentIndex, options.removable));
    list.replaceChildren(...items);
    empty.hidden = entries.length > 0;

    const title = empty.querySelector<HTMLElement>(".empty-title");
    if (title) {
      title.textContent =
        snapshot.tracks.length > 0 && needle ? "没有匹配的曲目" : options.emptyText;
    }
  }

  #createTrackItem(track: Track, index: number, currentIndex: number, removable: boolean): HTMLLIElement {
    const item = document.createElement("li");
    item.className = index === currentIndex ? "track is-current" : "track";
    item.dataset.index = String(index);
    item.title = `${track.path}\n单击播放`;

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

    const actions = document.createElement("div");
    actions.className = "track-actions";

    if (removable) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "track-remove";
      remove.dataset.action = "remove";
      remove.textContent = "移除";
      remove.title = `从列表移除：${track.name}`;
      actions.append(remove);
    }

    item.append(number, main, actions);
    return item;
  }
}
