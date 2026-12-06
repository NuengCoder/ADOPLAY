/**
 * 控制器层（MVC 中的 C）—— 绑定界面事件，协调模型与视图。
 * 事件驱动：用户操作 → 事件 → 控制器 → 模型更新 → 视图刷新。
 */
import type {
  AppLanguage,
  MenuAction,
  OnlineProvider,
  OnlineTrackRef,
  OpenResult,
  ToolName,
} from "../../shared/types";
import { applyTranslations, setLanguage, t } from "../i18n";
import { log } from "../log";
import { setupMediaSession } from "../mediaSession";
import { REPEAT_LABELS, type PlayerModel } from "../model/playerModel";
import type { PlayerView, ViewName } from "../view/playerView";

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
  /** 在线试听使用的独立音频元素，不进入播放列表。 */
  #preview: HTMLAudioElement | null = null;
  #previewId = "";
  /** 正在下载的在线结果 id，避免重复点击。 */
  #downloadingId = "";
  /** 识曲是否正在进行，避免重复录音。 */
  #recognizing = false;

  constructor(
    private readonly model: PlayerModel,
    private readonly view: PlayerView,
  ) {
    this.#preview = document.getElementById("online-preview") as HTMLAudioElement | null;

    this.#bindModel();
    this.#bindNav();
    this.#bindButtons();
    this.#bindTrackLists();
    this.#bindLibrary();
    this.#bindProgress();
    this.#bindVolume();
    this.#bindKeyboard();
    this.#bindDragAndDrop();
    this.#bindMenu();
    this.#bindOpenRequested();
    this.#bindPersistence();
    this.#bindDownload();
    this.#bindOnline();
    this.#bindAuth();
    this.#bindRecognize();
    this.#bindSettings();
    this.#bindWindow();
    void this.loadSettings();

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
      // 主播放器开始出声时，暂停在线试听，避免两路声音叠在一起。
      if (this.model.snapshot.status === "playing") this.#stopPreview();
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

  /** 左侧导航：仪表盘 / 本地曲库 / 播放列表 / 在线下载。 */
  #bindNav(): void {
    for (const item of document.querySelectorAll<HTMLElement>(".nav-item[data-view]")) {
      item.addEventListener("click", () => {
        const view = item.dataset.view as ViewName | undefined;
        if (!view) return;
        this.view.setView(view);
        if (view !== "online") this.#stopPreview();
        log("INFO", "切换页面", view);
      });
    }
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
    this.#on("btn-online", "click", () => this.view.setView("online"));
    this.#on("btn-repeat", "click", () => {
      this.model.cycleRepeat();
      this.view.showToast(`播放模式：${REPEAT_LABELS[this.model.snapshot.repeatMode]}`, "info");
    });
  }

  /**
   * 曲目列表：单击即播放。点击当前曲目时切换播放 / 暂停，
   * 点击「移除」按钮只做删除，不再需要双击。
   */
  #bindTrackLists(): void {
    for (const id of ["playlist", "library-list", "playlist-view"]) {
      const list = document.getElementById(id);
      if (!list) continue;

      list.addEventListener("click", (event) => {
        const target = event.target as HTMLElement | null;
        const item = target?.closest<HTMLElement>("[data-index]");
        if (!item) return;

        const index = Number(item.dataset.index);
        if (!Number.isInteger(index)) return;

        if (target?.closest("[data-action='remove']")) {
          this.model.removeAt(index);
          return;
        }

        if (index === this.model.snapshot.currentIndex) {
          void this.model.toggle();
          return;
        }

        void this.model.playAt(index);
      });
    }
  }

  /** 本地曲库：关键词过滤与快捷打开。 */
  #bindLibrary(): void {
    const filter = document.getElementById("library-filter") as HTMLInputElement | null;
    filter?.addEventListener("input", () => {
      this.view.setLibraryFilter(filter.value);
      this.view.render(this.model.snapshot);
    });

    this.#on("btn-library-open", "click", () => void this.openFiles());
    this.#on("btn-library-folder", "click", () => void this.openFolder());
    this.#on("btn-playlist-clear", "click", () => this.model.clear());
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
      const typing =
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target instanceof HTMLInputElement ||
          event.target instanceof HTMLTextAreaElement);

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
          this.view.setView("online");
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

  /** 直接链接下载：弹窗、进度与完成后的加入列表。 */
  #bindDownload(): void {
    this.#on("btn-download", "click", () => this.view.openDownloadDialog());
    this.#on("btn-download-close", "click", () => this.view.closeDownloadDialog());
    this.#on("btn-download-confirm", "click", () => void this.downloadOnline());

    window.adoplay.onDownloadProgress((percent) => {
      this.view.setDownloadStatus(`正在下载… ${percent}%`);
      this.view.setOnlineStatus(`正在下载… ${percent}%`);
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

  /** 在线搜索：来源选择、工具状态、结果试听与下载。 */
  #bindOnline(): void {
    const form = document.getElementById("online-form") as HTMLFormElement | null;
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.searchOnline();
    });

    this.view.onlineProvider.addEventListener("change", () => {
      const label = this.view.onlineProvider.selectedOptions[0]?.textContent ?? "";
      this.view.setOnlineStatus(`来源：${label}`);
    });

    const results = document.getElementById("online-results");
    results?.addEventListener("click", (event) => {
      const target = event.target as HTMLElement | null;
      const item = target?.closest<HTMLElement>(".result");
      const ref = item ? this.#trackRef(item) : null;
      if (!ref || !item) return;

      const key = item.dataset.key ?? ref.id;

      if (target?.closest("[data-preview]")) {
        void this.togglePreview(ref, key);
        return;
      }

      if (target?.closest("[data-download]")) {
        void this.downloadResult(ref, item.dataset.title ?? "", key);
      }
    });

    this.#preview?.addEventListener("ended", () => {
      this.#previewId = "";
      this.view.setPreviewState(null);
    });

    this.#on("btn-install-ytdlp", "click", () => void this.installTool("yt-dlp"));
    this.#on("btn-install-ffmpeg", "click", () => void this.installTool("ffmpeg"));

    window.adoplay.onToolProgress((progress) => {
      this.view.setToolProgress(progress);
      if (progress.tool === "ffmpeg" && this.#downloadingId) {
        this.view.setOnlineStatus(`正在准备 MP3 转换组件… ${progress.percent}%`);
      }
    });
    void this.refreshTools();
  }

  /** 从结果 DOM 读取试听 / 下载需要的引用。 */
  #trackRef(item: HTMLElement): OnlineTrackRef | null {
    const source = item.dataset.source;
    if (source !== "youtube" && source !== "bilibili" && source !== "soundcloud") return null;
    const id = item.dataset.id;
    const url = item.dataset.url;
    if (!id || !url) return null;
    return { id, source, url };
  }

  /** 刷新 yt-dlp / ffmpeg 状态。 */
  async refreshTools(): Promise<void> {
    try {
      this.view.setToolsStatus(await window.adoplay.toolsStatus());
    } catch (error) {
      log("ERROR", "读取工具状态失败", String(error));
    }
  }

  /** 下载 / 安装内置工具。 */
  async installTool(tool: ToolName): Promise<void> {
    this.view.setToolProgress({ tool, percent: 0, received: 0, total: 0 });
    this.view.setOnlineStatus(`正在下载 ${tool}…`);
    log("INFO", "安装工具", tool);

    try {
      const result = await window.adoplay.installTool(tool);
      if (!result.ok) {
        this.view.setOnlineStatus(`${tool} 安装失败：${result.error}`, "error");
        return;
      }
      this.view.setToolsStatus(result.status);
      this.view.setOnlineStatus(`${tool} 已就绪`, "ok");
      this.view.showToast(`${tool} 已就绪`, "ok");
    } catch (error) {
      this.view.setOnlineStatus(`${tool} 安装失败`, "error");
      log("ERROR", "安装工具失败", String(error));
    } finally {
      this.view.finishToolProgress();
      await this.refreshTools();
    }
  }

  /** 搜索当前来源。 */
  async searchOnline(): Promise<void> {
    const query = this.view.onlineQuery.value.trim();
    if (!query) {
      this.view.setOnlineStatus("请先输入关键词", "error");
      this.view.onlineQuery.focus();
      return;
    }

    const provider = this.view.onlineProvider.value as OnlineProvider;
    const label = this.view.onlineProvider.selectedOptions[0]?.textContent ?? provider;
    this.view.setOnlineBusy(true);
    this.view.setOnlineStatus(`正在 ${label} 搜索…`);
    log("INFO", "在线搜索", `${provider} / ${query}`);

    try {
      const result = await window.adoplay.searchOnline(query, provider);
      if (!result.ok) {
        this.view.renderOnlineResults([]);
        this.view.setOnlineStatus(result.error, "error");
        log("ERROR", "在线搜索失败", result.error);
        return;
      }

      this.view.renderOnlineResults(result.results);
      this.view.setOnlineStatus(
        result.results.length > 0
          ? `找到 ${result.results.length} 个结果，可先试听再下载`
          : "没有找到结果，换个关键词或来源试试",
      );
      log("INFO", "在线搜索完成", `${result.results.length} 个结果`);
    } catch (error) {
      this.view.setOnlineStatus("搜索失败，请检查网络后重试", "error");
      log("ERROR", "在线搜索失败", String(error));
    } finally {
      this.view.setOnlineBusy(false);
      await this.refreshTools();
    }
  }

  /** 试听：第一次点击解析音频流，再次点击暂停 / 继续。 */
  async togglePreview(ref: OnlineTrackRef, key: string): Promise<void> {
    if (!this.#preview) return;

    if (this.#previewId === key) {
      if (this.#preview.paused) {
        await this.#preview.play().catch(() => this.view.setOnlineStatus("试听失败", "error"));
        this.view.setPreviewState(key);
      } else {
        this.#preview.pause();
        this.view.setPreviewState(null);
      }
      return;
    }

    this.#stopPreview();
    this.view.setOnlineStatus("正在准备试听…");

    try {
      const result = await window.adoplay.previewOnline(ref);
      if (!result.ok) {
        this.view.setOnlineStatus(result.error, "error");
        return;
      }

      this.#previewId = key;
      this.#preview.src = result.streamUrl;
      this.#preview.currentTime = 0;
      await this.#preview.play();
      this.view.setPreviewState(key);
      this.view.setOnlineStatus(`正在试听：${result.title} — ${result.author}`, "ok");
      log("INFO", "在线试听", result.title);
    } catch (error) {
      this.view.setOnlineStatus("试听失败，可能是网络或音频流不可用", "error");
      log("ERROR", "在线试听失败", String(error));
    }
  }

  #stopPreview(): void {
    if (!this.#preview) return;
    if (!this.#preview.paused) this.#preview.pause();
    this.#previewId = "";
    this.view.setPreviewState(null);
  }

  /** 下载某条搜索结果，转换后加入播放列表。 */
  async downloadResult(ref: OnlineTrackRef, title: string, key: string): Promise<void> {
    if (this.#downloadingId) return;

    this.#downloadingId = key;
    this.view.setResultBusy(key, true);
    this.view.setOnlineStatus(`正在下载：${title}`);
    log("INFO", "在线下载", `${ref.source} / ${title}`);

    try {
      const result = await window.adoplay.downloadOnline(ref, title);
      if (!result.ok) {
        this.view.setOnlineStatus(`下载失败：${result.error}`, "error");
        log("ERROR", "在线下载失败", result.error);
        return;
      }

      const added = this.model.addTracks([result.track]);
      this.view.showToast(
        added > 0 ? `已下载并加入列表：${result.track.name}` : "该音频已经在播放列表中",
        "info",
      );
      if (result.track.format.toUpperCase() !== "MP3") {
        this.view.showToast(
          `已保存 ${result.track.format.toUpperCase()}；ffmpeg 不可用，未能转成 MP3`,
          "info",
        );
      }
      this.view.setOnlineStatus(`已保存：${result.track.path}`, "ok");
    } catch (error) {
      this.view.setOnlineStatus("下载失败，请检查网络后重试", "error");
      log("ERROR", "在线下载失败", String(error));
    } finally {
      this.#downloadingId = "";
      this.view.setResultBusy(key, false);
      await this.refreshTools();
    }
  }

  // ── 账号 ──────────────────────────────────────────────────

  /** 登录 / 注册 / 第三方登录 / 退出。 */
  #bindAuth(): void {
    this.#on("btn-auth", "click", () => this.view.openAuthDialog("signin"));
    this.#on("btn-logout", "click", () => void this.logout());
    this.#on("auth-cancel", "click", () => this.view.closeAuthDialog());
    this.#on("auth-tab-signin", "click", () => this.view.setAuthMode("signin"));
    this.#on("auth-tab-signup", "click", () => this.view.setAuthMode("signup"));
    this.#on("auth-submit", "click", () => void this.submitAuth());
    this.#on("auth-google", "click", () => void this.oauth("google"));
    this.#on("auth-github", "click", () => void this.oauth("github"));

    for (const id of ["auth-email", "auth-password", "auth-name"]) {
      document.getElementById(id)?.addEventListener("keydown", (event) => {
        if ((event as KeyboardEvent).key === "Enter") void this.submitAuth();
      });
    }

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !this.view.authDialogHidden) this.view.closeAuthDialog();
    });

    window.adoplay.onDeviceCode((info) => this.view.setDeviceCode(info));
    void window.adoplay.authProviders().then((providers) => this.view.setOAuthProviders(providers));
    void this.restoreAuth();
  }

  async restoreAuth(): Promise<void> {
    try {
      this.view.setUser(await window.adoplay.authCurrent());
    } catch (error) {
      log("ERROR", "恢复登录状态失败", String(error));
    }
  }

  async submitAuth(): Promise<void> {
    const email = this.view.authEmailValue.trim();
    const password = this.view.authPasswordValue;
    const name = this.view.authNameValue.trim();

    if (!email) {
      this.view.setAuthStatus("请输入邮箱", "error");
      return;
    }
    if (password.length < 6) {
      this.view.setAuthStatus("密码至少需要 6 位", "error");
      return;
    }

    this.view.setAuthBusy(true);
    this.view.setAuthStatus("请稍候…");

    try {
      const result =
        this.view.authMode === "signup"
          ? await window.adoplay.authSignUp(email, password, name)
          : await window.adoplay.authSignIn(email, password);

      if (!result.ok) {
        this.view.setAuthStatus(result.error, "error");
        return;
      }

      this.view.setUser(result.user);
      this.view.closeAuthDialog();
      this.view.showToast(`欢迎，${result.user.name}`, "ok");
    } catch (error) {
      this.view.setAuthStatus("登录失败，请重试", "error");
      log("ERROR", "账号操作失败", String(error));
    } finally {
      this.view.setAuthBusy(false);
    }
  }

  async oauth(provider: "google" | "github"): Promise<void> {
    this.view.setAuthBusy(true);
    this.view.setAuthStatus("正在打开浏览器…");

    try {
      const result = await window.adoplay.authOAuth(provider);
      if (!result.ok) {
        this.view.setAuthStatus(result.error, "error");
        return;
      }
      this.view.setUser(result.user);
      this.view.closeAuthDialog();
      this.view.showToast(`欢迎，${result.user.name}`, "ok");
    } catch (error) {
      this.view.setAuthStatus("第三方登录失败", "error");
      log("ERROR", "第三方登录失败", String(error));
    } finally {
      this.view.setAuthBusy(false);
    }
  }

  async logout(): Promise<void> {
    try {
      await window.adoplay.authSignOut();
    } finally {
      this.view.setUser(null);
      this.view.showToast(t("已退出登录"), "info");
    }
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

  // ── 设置 ──────────────────────────────────────────────────

  async loadSettings(): Promise<void> {
    try {
      const settings = await window.adoplay.getSettings();
      setLanguage(settings.language);
      applyTranslations();
      this.view.setSettings(settings);
      this.view.onlineProvider.value = settings.defaultProvider;
      this.view.setView(this.view.currentView);
      this.view.render(this.model.snapshot);
    } catch (error) {
      log("ERROR", "读取设置失败", String(error));
    }
  }

  #bindSettings(): void {
    this.#on("btn-settings-save", "click", () => void this.saveSettings());
    this.#on("btn-open-config", "click", () => void window.adoplay.openConfigDir());
    this.#on("btn-contact-discord", "click", () =>
      void window.adoplay.openExternal("https://discord.gg/gpUxpVuyV"),
    );
    this.#on("btn-contact-github", "click", () =>
      void window.adoplay.openExternal("https://github.com/NuengCoder/ADOPLAY"),
    );

    const language = document.getElementById("setting-language") as HTMLSelectElement | null;
    language?.addEventListener("change", () => {
      setLanguage(language.value as AppLanguage);
      applyTranslations();
      this.view.setView(this.view.currentView);
      this.view.render(this.model.snapshot);
    });
  }

  async saveSettings(): Promise<void> {
    try {
      const saved = await window.adoplay.saveSettings(this.view.settingsDraft);
      setLanguage(saved.language);
      applyTranslations();
      this.view.setSettings(saved);
      this.view.onlineProvider.value = saved.defaultProvider;
      this.view.setView(this.view.currentView);
      this.view.render(this.model.snapshot);
      this.view.setSettingsStatus(t("设置已保存"), "ok");
    } catch (error) {
      this.view.setSettingsStatus(t("保存失败，请重试"), "error");
      log("ERROR", "保存设置失败", String(error));
    }
  }

  // ── 识曲 ──────────────────────────────────────────────────

  #bindRecognize(): void {
    this.#on("btn-recognize", "click", () => void this.recognize());
    this.#on("btn-recognize-youtube", "click", () => void this.searchRecognized("youtube"));
    this.#on("btn-recognize-soundcloud", "click", () => void this.searchRecognized("soundcloud"));
    this.#on("btn-recognize-open", "click", () => {
      const url = this.view.recognizedShazamUrl;
      if (url) void window.adoplay.openExternal(url);
    });
  }

  async recognize(): Promise<void> {
    if (this.#recognizing) return;
    this.#recognizing = true;
    this.view.setRecognizeBusy(true, t("正在聆听…"));
    this.view.setRecognizeStatus(t("请播放音乐，正在录音 6 秒…"));

    let stream: MediaStream | null = null;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };

      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      recorder.start();
      await new Promise((resolve) => setTimeout(resolve, 6000));
      recorder.stop();
      await stopped;

      stream.getTracks().forEach((track) => track.stop());
      stream = null;

      this.view.setRecognizeBusy(true, t("正在识别…"));
      this.view.setRecognizeStatus(t("正在分析音频指纹…"));

      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      const pcm = await toPcm16k(blob);
      const result = await window.adoplay.recognizeAudio(pcm);

      this.view.renderRecognition(result);
      this.view.setRecognizeBusy(false, result.ok ? t("再识别一次") : t("再试一次"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log("ERROR", "识曲失败", message);
      this.view.setRecognizeBusy(false, t("再试一次"));
      this.view.setRecognizeStatus(
        /Permission|NotAllowed|denied/i.test(message)
          ? t("没有麦克风权限，请在系统设置中允许 ADOPLAY 使用麦克风")
          : t("识曲失败，请检查麦克风后重试"),
        "error",
      );
    } finally {
      this.#recognizing = false;
      stream?.getTracks().forEach((track) => track.stop());
    }
  }

  async searchRecognized(provider: "youtube" | "soundcloud"): Promise<void> {
    const query = this.view.recognizedQuery;
    if (!query) return;

    this.view.onlineProvider.value = provider;
    this.view.onlineQuery.value = query;
    this.view.setView("online");
    await this.searchOnline();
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

/** 把录音 Blob 解码并重采样成 16kHz / 16bit / 单声道 PCM。 */
async function toPcm16k(blob: Blob): Promise<ArrayBuffer> {
  const data = await blob.arrayBuffer();
  const context = new AudioContext();

  try {
    const decoded = await context.decodeAudioData(data);
    const rate = 16000;
    const length = Math.max(1, Math.ceil(decoded.duration * rate));
    const offline = new OfflineAudioContext(1, length, rate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();

    const rendered = await offline.startRendering();
    const channel = rendered.getChannelData(0);
    const pcm = new Int16Array(channel.length);

    for (let index = 0; index < channel.length; index += 1) {
      const sample = Math.max(-1, Math.min(1, channel[index]));
      pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }

    return pcm.buffer as ArrayBuffer;
  } finally {
    await context.close();
  }
}
