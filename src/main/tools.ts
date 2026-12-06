/**
 * 内置外部工具管理：yt-dlp 与 ffmpeg。
 *
 * 查找顺序：
 *   1. 安装包内置的 resources/bin（打包时由 assets/bin 复制）；
 *   2. 用户配置目录下的 bin（应用自动下载到这里，无需管理员权限）；
 *   3. 系统 PATH。
 *
 * yt-dlp 在首次需要时会自动下载到用户目录，因此对用户来说等同于内置；
 * ffmpeg 体积较大，只在用户点击「下载 ffmpeg」时才下载。
 */
import { BrowserWindow, app } from "electron";
import { execFile } from "node:child_process";
import { chmod, mkdir, open, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import type {
  ToolInfo,
  ToolInstallResult,
  ToolName,
  ToolProgress,
  ToolsStatus,
} from "../shared/types";
import { writeLog } from "./log";

interface ToolDefinition {
  /** 版本检测参数。 */
  versionArgs: string[];
  /** 下载地址；返回空字符串表示当前平台不支持自动下载。 */
  downloadUrl(): string;
}

const DEFINITIONS: Record<ToolName, ToolDefinition> = {
  "yt-dlp": {
    versionArgs: ["--version"],
    downloadUrl: () =>
      process.platform === "win32"
        ? "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
        : "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp",
  },
  ffmpeg: {
    versionArgs: ["-version"],
    downloadUrl: () => {
      if (process.platform === "win32") {
        return "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-win32-x64";
      }
      if (process.platform === "linux") {
        return process.arch === "arm64"
          ? "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-linux-arm64"
          : "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-linux-x64";
      }
      if (process.platform === "darwin") {
        return process.arch === "arm64"
          ? "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-darwin-arm64"
          : "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-darwin-x64";
      }
      return "";
    },
  },
};

const cache = new Map<ToolName, { info: ToolInfo; at: number }>();
const CACHE_TTL = 10_000;

function executableName(name: ToolName): string {
  return process.platform === "win32" ? `${name}.exe` : name;
}

function bundledCandidates(name: ToolName): string[] {
  const file = executableName(name);
  if (app.isPackaged) return [path.join(process.resourcesPath, "bin", file)];
  return [
    path.join(app.getAppPath(), "assets", "bin", file),
    path.join(app.getAppPath(), "bin", file),
  ];
}

function userPath(name: ToolName): string {
  return path.join(app.getPath("userData"), "bin", executableName(name));
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** 执行 --version / -version，成功时返回第一行版本号。 */
function probe(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 6000, windowsHide: true }, (error, stdout) => {
      if (error) {
        resolve("");
        return;
      }
      const line = String(stdout).split(/\r?\n/).find((item) => item.trim().length > 0);
      resolve((line ?? "").trim().slice(0, 80));
    });
  });
}

/** 查询一个工具的状态（带短缓存，避免频繁启动子进程）。 */
export async function getToolInfo(name: ToolName, force = false): Promise<ToolInfo> {
  const cached = cache.get(name);
  if (!force && cached && Date.now() - cached.at < CACHE_TTL) return cached.info;

  const definition = DEFINITIONS[name];

  for (const candidate of bundledCandidates(name)) {
    if (await isFile(candidate)) {
      const version = await probe(candidate, definition.versionArgs);
      const info: ToolInfo = { installed: true, path: candidate, source: "bundled", version };
      cache.set(name, { info, at: Date.now() });
      return info;
    }
  }

  const downloaded = userPath(name);
  if (await isFile(downloaded)) {
    const version = await probe(downloaded, definition.versionArgs);
    const info: ToolInfo = { installed: true, path: downloaded, source: "downloaded", version };
    cache.set(name, { info, at: Date.now() });
    return info;
  }

  const systemVersion = await probe(name, definition.versionArgs);
  if (systemVersion) {
    const info: ToolInfo = { installed: true, path: name, source: "system", version: systemVersion };
    cache.set(name, { info, at: Date.now() });
    return info;
  }

  const info: ToolInfo = { installed: false, path: "", source: "", version: "" };
  cache.set(name, { info, at: Date.now() });
  return info;
}

/** 返回可用路径；未安装时返回空字符串。 */
export async function getToolPath(name: ToolName): Promise<string> {
  const info = await getToolInfo(name);
  return info.installed ? info.path : "";
}

export async function toolsStatus(): Promise<ToolsStatus> {
  const [ytdlp, ffmpeg] = await Promise.all([
    getToolInfo("yt-dlp", true),
    getToolInfo("ffmpeg", true),
  ]);
  return { ytdlp, ffmpeg };
}

function broadcast(progress: ToolProgress): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send("tools:progress", progress);
  }
}

/** 流式下载到临时文件，校验长度后重命名。 */
async function download(
  tool: ToolName,
  url: string,
  destination: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": "ADOPLAY/1.0" },
      signal: AbortSignal.timeout(30 * 60 * 1000),
    });
  } catch {
    throw new Error("无法连接下载服务器，请检查网络或代理");
  }

  if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）`);
  if (!response.body) throw new Error("下载服务器没有返回内容");

  const total = Number(response.headers.get("content-length") ?? 0);
  const partial = `${destination}.part`;
  let received = 0;

  const handle = await open(partial, "w");
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      await handle.write(chunk);
      received += chunk.byteLength;
      broadcast({
        tool,
        percent: total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0,
        received,
        total,
      });
    }
  } finally {
    await handle.close();
  }

  if (total > 0 && received < total) {
    await rm(partial, { force: true });
    throw new Error("下载不完整，请重试");
  }

  await rename(partial, destination);
  try {
    await chmod(destination, 0o755);
  } catch {
    // Windows 上不需要可执行位。
  }

  broadcast({ tool, percent: 100, received, total });
}

/** 安装 / 下载一个工具到用户配置目录。 */
export async function installTool(tool: ToolName): Promise<ToolInstallResult> {
  const current = await getToolInfo(tool, true);
  if (current.installed) {
    return { ok: true, status: await toolsStatus() };
  }

  const definition = DEFINITIONS[tool];
  const url = definition.downloadUrl();
  if (!url) {
    return { ok: false, error: "当前平台不支持自动下载，请手动安装后加入 PATH" };
  }

  const destination = userPath(tool);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeLog("INFO", "下载工具", `${tool} ← ${url}`);

  try {
    await download(tool, url, destination);
  } catch (error) {
    const message = error instanceof Error ? error.message : "下载失败";
    await writeLog("ERROR", "下载工具失败", `${tool}：${message}`);
    return { ok: false, error: message };
  }

  const version = await probe(destination, definition.versionArgs);
  if (!version) {
    await rm(destination, { force: true });
    return { ok: false, error: "下载的文件无法运行，请检查网络或杀毒软件拦截" };
  }

  cache.delete(tool);
  await writeLog("INFO", "工具安装完成", `${tool} ${version} → ${destination}`);
  return { ok: true, status: await toolsStatus() };
}

/** 需要时自动安装（例如搜索非 YouTube 来源前确保 yt-dlp 可用）。 */
export async function ensureTool(tool: ToolName): Promise<ToolInstallResult> {
  const info = await getToolInfo(tool, true);
  if (info.installed) return { ok: true, status: await toolsStatus() };
  return installTool(tool);
}
