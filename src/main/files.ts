/**
 * 文件相关的主进程工具：校验音频路径、扫描文件夹、生成安全的下载文件名。
 * 供主进程 IPC 与在线下载模块复用。
 */
import { BrowserWindow, app } from "electron";
import { mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { DownloadResult, OpenResult, RejectedFile, Track } from "../shared/types";
import { writeLog } from "./log";

/** 支持的音频扩展名。 */
export const SUPPORTED = new Set([".mp3", ".wav", ".ogg", ".flac", ".m4a", ".webm"]);

/** 递归扫描目录时的上限，避免误选硬盘根目录时卡死。 */
export const MAX_SCANNED_FILES = 2000;
export const MAX_SCAN_DEPTH = 8;

/** 在线下载的单个文件上限：200MB。 */
export const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;

/** 常见音频 Content-Type → 扩展名。 */
export const AUDIO_TYPES: Record<string, string> = {
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/wave": ".wav",
  "audio/ogg": ".ogg",
  "application/ogg": ".ogg",
  "audio/flac": ".flac",
  "audio/x-flac": ".flac",
  "audio/mp4": ".m4a",
  "audio/x-m4a": ".m4a",
  "audio/aac": ".m4a",
  "audio/webm": ".webm",
};

/** 校验路径并转换为曲目描述；失败时返回拒绝原因。 */
export async function describeTrack(filePath: string): Promise<Track | RejectedFile> {
  const name = path.basename(filePath);
  const format = path.extname(filePath).slice(1).toUpperCase();

  if (!SUPPORTED.has(path.extname(filePath).toLowerCase())) {
    return { name, reason: `不支持的格式（${format || "未知"}）` };
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) return { name, reason: "不是有效的文件" };
    if (info.size === 0) return { name, reason: "文件为空或已损坏" };
  } catch {
    return { name, reason: "文件不存在或无法读取" };
  }

  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    path: filePath,
    url: pathToFileURL(filePath).href,
    name: path.basename(filePath, path.extname(filePath)),
    format,
  };
}

/**
 * 把「文件或文件夹」展开为音频文件路径。
 * 缺失的路径原样保留，交给 describeTrack 给出「不存在」的拒绝原因；
 * 没有音频文件的空文件夹会以拒绝项返回，便于界面给出中文提示。
 */
export async function collectAudioFiles(
  inputPaths: string[],
): Promise<{ files: string[]; rejected: RejectedFile[] }> {
  const files: string[] = [];
  const rejected: RejectedFile[] = [];

  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_SCAN_DEPTH || files.length >= MAX_SCANNED_FILES) return;

    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      if (files.length >= MAX_SCANNED_FILES) return;
      const fullPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
        continue;
      }

      if (entry.isFile() && SUPPORTED.has(path.extname(entry.name).toLowerCase())) {
        files.push(fullPath);
      }
    }
  };

  for (const input of inputPaths) {
    let info;
    try {
      info = await stat(input);
    } catch {
      files.push(input);
      continue;
    }

    if (!info.isDirectory()) {
      files.push(input);
      continue;
    }

    const before = files.length;
    await walk(input, 0);
    const found = files.length - before;
    await writeLog("INFO", "扫描文件夹", `${input} 找到 ${found} 个音频文件`);

    if (found === 0) {
      rejected.push({ name: path.basename(input), reason: "文件夹中没有可播放的音频文件" });
    }
  }

  return { files, rejected };
}

/** 批量校验路径（支持文件夹），挑出可播放的曲目与被拒绝的文件。 */
export async function describePaths(inputPaths: string[]): Promise<OpenResult> {
  const { files, rejected: emptyFolders } = await collectAudioFiles(inputPaths);
  const tracks: Track[] = [];
  const rejected: RejectedFile[] = [...emptyFolders];

  for (const filePath of files) {
    const result = await describeTrack(filePath);
    if ("reason" in result) rejected.push(result);
    else tracks.push(result);
  }

  return { tracks, rejected };
}

/** 在线下载的保存目录：默认「下载/ADOPLAY」，可用 ADOPLAY_DOWNLOAD_DIR 覆盖。 */
export function downloadDirectory(): string {
  return process.env.ADOPLAY_DOWNLOAD_DIR
    ? path.resolve(process.env.ADOPLAY_DOWNLOAD_DIR)
    : path.join(app.getPath("downloads"), "ADOPLAY");
}

/** 去掉 Windows 文件名中的非法字符。 */
export function safeFileName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "在线音频";
}

/** 避免覆盖同名文件：依次尝试「名字 (1)」「名字 (2)」… */
export async function uniqueFilePath(directory: string, base: string, extension: string): Promise<string> {
  for (let index = 0; index < 1000; index += 1) {
    const suffix = index === 0 ? "" : ` (${index})`;
    const candidate = path.join(directory, `${base}${suffix}${extension}`);
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
  return path.join(directory, `${base}-${Date.now()}${extension}`);
}

/** 向所有窗口广播下载进度。 */
export function broadcastDownloadProgress(percent: number): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send("download:progress", percent);
  }
}

/** 从 http(s) 链接直接下载音频到本地并返回曲目信息。 */
export async function downloadDirectAudio(rawUrl: string): Promise<DownloadResult> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "链接格式不正确，请粘贴 http(s):// 开头的音频地址" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "只支持 http(s) 链接" };
  }

  let response: Response;
  try {
    response = await fetch(url, { redirect: "follow" });
  } catch {
    return { ok: false, error: "无法连接网络或链接已失效" };
  }

  if (!response.ok) return { ok: false, error: `服务器返回 ${response.status}` };
  if (!response.body) return { ok: false, error: "服务器没有返回文件内容" };

  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  let nameFromUrl = "在线音频";
  try {
    nameFromUrl = decodeURIComponent(path.basename(url.pathname)) || "在线音频";
  } catch {
    // 非法转义时使用默认名字。
  }

  const urlExtension = path.extname(nameFromUrl).toLowerCase();
  const extension = SUPPORTED.has(urlExtension) ? urlExtension : AUDIO_TYPES[contentType];
  if (!extension) return { ok: false, error: "链接不是受支持的音频文件" };

  const baseName = safeFileName(path.basename(nameFromUrl, path.extname(nameFromUrl)));
  const directory = downloadDirectory();

  try {
    await mkdir(directory, { recursive: true });
  } catch {
    return { ok: false, error: "无法创建下载目录" };
  }

  const filePath = await uniqueFilePath(directory, baseName, extension);
  const total = Number(response.headers.get("content-length") ?? 0);
  let received = 0;

  const handle = await open(filePath, "w");
  try {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      await handle.write(chunk);
      received += chunk.byteLength;
      if (received > MAX_DOWNLOAD_BYTES) throw new Error("文件超过 200MB");
      if (total > 0) broadcastDownloadProgress(Math.round((received / total) * 100));
    }
  } catch (error) {
    await handle.close();
    await rm(filePath, { force: true });
    const reason = error instanceof Error && error.message === "文件超过 200MB" ? error.message : "下载中断，请重试";
    await writeLog("ERROR", "下载失败", `${url.href}：${String(error)}`);
    return { ok: false, error: reason };
  }

  await handle.close();

  const track = await describeTrack(filePath);
  if ("reason" in track) {
    await rm(filePath, { force: true });
    return { ok: false, error: track.reason };
  }

  await writeLog(
    "INFO",
    "下载音频",
    `${url.href} → ${filePath}（${Math.max(1, Math.round(received / 1024))} KB）`,
  );
  return { ok: true, track };
}

/** 原子写入 JSON 文件（先写临时文件再重命名），避免中断时留下半个文件。 */
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2), "utf8");
  await rename(temp, file);
}
