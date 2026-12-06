/**
 * 在线音乐：多来源搜索、解析音频流、本地代理试听、下载并转成 MP3。
 *
 * 搜索来源：
 * - YouTube：直接解析搜索结果页的 ytInitialData，不依赖额外工具；
 * - Bilibili / SoundCloud：通过内置 yt-dlp 的 `bilisearch` / `scsearch` 搜索。
 *
 * 音频解析：
 * - YouTube 优先走 youtubei ANDROID_VR，失败后尝试 yt-dlp、Piped、Invidious；
 * - 其他来源直接交给 yt-dlp。
 *
 * 试听通过 127.0.0.1 本地代理转发（支持 Range）；下载优先用 ffmpeg 转 MP3。
 */
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import type {
  DownloadResult,
  OnlineProvider,
  OnlineSearchResult,
  OnlineStreamResult,
  OnlineTrack,
  OnlineTrackRef,
} from "../shared/types";
import {
  MAX_DOWNLOAD_BYTES,
  broadcastDownloadProgress,
  describeTrack,
  downloadDirectory,
  safeFileName,
  uniqueFilePath,
} from "./files";
import { writeLog } from "./log";
import { ensureTool, getToolPath } from "./tools";
import { appFetch } from "./http";

/** 搜索页与普通网页请求使用的 UA。 */
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
/** 音频流请求使用的 UA：与 youtubei 的 ANDROID_VR 客户端保持一致。 */
const PLAYER_UA =
  "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US; Quest 3) gzip";
/**
 * 可选的 YouTube youtubei key，从 `.env` 读取。
 * 不硬编码，避免被 GitHub 密钥扫描标记；未配置时跳过 youtubei，使用 yt-dlp / 公共实例。
 */
function youtubeKey(): string {
  return process.env.ADOPLAY_YOUTUBE_KEY?.trim() ?? "";
}
const SEARCH_LIMIT = 16;
const MAX_SEARCH_BYTES = 4 * 1024 * 1024;

/**
 * YouTube 直连被限制（例如「Sign in to confirm you're not a bot」）时，
 * 依次尝试这些公共前端实例。实例随时可能失效，失败会静默跳过。
 */
const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://pipedapi.leptons.xyz",
  "https://pipedapi.drgns.space",
  "https://pipedapi.ducks.party",
];

const INVIDIOUS_INSTANCES = [
  "https://yt.chocolatemoo53.com",
  "https://invidious.f5.si",
  "https://invidious.privacyredirect.com",
  "https://iv.melmac.space",
  "https://invidious.materialio.us",
];

// ── 工具函数 ────────────────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 读取 YouTube 文本节点：{ runs: [{ text }] } 或 { simpleText }。 */
function runsText(node: unknown): string {
  const record = asRecord(node);
  if (!record) return "";
  if (Array.isArray(record.runs)) {
    return record.runs
      .map((run) => {
        const item = asRecord(run);
        return item && typeof item.text === "string" ? item.text : "";
      })
      .join("");
  }
  return typeof record.simpleText === "string" ? record.simpleText : "";
}

/** 从 start 处的 '{' 开始，找到配对 '}' 的位置（字符串与转义安全）。 */
function findJsonEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  return -1;
}

/** 秒数 → mm:ss / h:mm:ss。 */
function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 是否是 HLS（m3u8）音频流。 */
function isHls(audio: ResolvedAudio): boolean {
  return /m3u8/i.test(audio.protocol) || /\.m3u8(\?|$)/i.test(audio.url);
}

/** 读取文件头，用于识别下载到的内容是不是音频。 */
async function readHead(file: string, length = 16): Promise<Buffer> {
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** 常见音频容器 / 编码的文件头；HTML、JSON 等错误页会被拒绝。 */
function isAudioHead(head: Buffer): boolean {
  if (head.length < 4) return false;
  const text = head.toString("latin1");

  if (/^\s*</.test(text) || text.startsWith("{")) return false;
  if (text.startsWith("ID3")) return true;
  if (text.slice(4, 8) === "ftyp") return true;
  if (text.startsWith("OggS") || text.startsWith("RIFF") || text.startsWith("fLaC")) return true;
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true;
  // MP3 帧同步：0xFF 0xEx / 0xFx。
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return true;
  return false;
}

/**
 * 流式下载到文件，断线时用 Range 续传。
 * 某些网络 / 代理会在传输中途断开，直接 fetch 会得到 `terminated`。
 */
export async function downloadToFile(
  url: string,
  headers: Record<string, string>,
  destination: string,
  onProgress: (percent: number) => void,
): Promise<number> {
  const maxAttempts = 5;
  let received = 0;
  let total = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const requestHeaders: Record<string, string> = { ...headers };
    if (received > 0) requestHeaders.range = `bytes=${received}-`;

    let response: Response;
    try {
      response = await appFetch(url, { headers: requestHeaders }, 10 * 60 * 1000);
    } catch (error) {
      if (attempt === maxAttempts - 1) throw error;
      await sleep(800 * (attempt + 1));
      continue;
    }

    if (response.status === 416) break;
    if (!response.ok || !response.body) throw new Error(`下载音频流失败（${response.status}）`);

    const contentType = response.headers.get("content-type") ?? "";
    if (/text\/html|application\/json/i.test(contentType)) {
      throw new Error("下载到的不是音频（可能需要登录或链接已失效）");
    }

    if (response.status === 200 && received > 0) {
      // 服务器忽略了 Range，只能从头重新下载。
      received = 0;
      await rm(destination, { force: true });
    }

    const rangeHeader = response.headers.get("content-range");
    if (rangeHeader) {
      const match = /\/(\d+)\s*$/.exec(rangeHeader);
      if (match) total = Number(match[1]);
    } else {
      const length = Number(response.headers.get("content-length") ?? 0);
      if (length > 0) total = received + length;
    }

    const handle = await open(destination, received > 0 ? "a" : "w");
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        await handle.write(chunk);
        received += chunk.byteLength;
        if (received > MAX_DOWNLOAD_BYTES) throw new Error("文件超过 200MB");
        if (total > 0) onProgress(Math.min(99, Math.round((received / total) * 100)));
      }
    } catch (error) {
      await handle.close();
      if (error instanceof Error && error.message.includes("200MB")) throw error;
      if (attempt === maxAttempts - 1) throw error;
      await sleep(800 * (attempt + 1));
      continue;
    }

    await handle.close();
    if (total === 0 || received >= total) break;
    await sleep(500);
  }

  if (total > 0 && received < total) {
    throw new Error("下载不完整，已重试多次仍失败，请检查网络或代理");
  }

  return received;
}

/** 执行 yt-dlp 并返回 stdout。 */
function runYtDlp(tool: string, args: string[], timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      tool,
      args,
      { timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        const output = String(stdout);
        const errors = String(stderr);

        // yt-dlp 在「搜索无结果」时可能以 0 退出但把错误写到 stderr，需要显式识别。
        if (error || (!output.trim() && /ERROR:/i.test(errors))) {
          const line =
            errors.split(/\r?\n/).find((item) => /ERROR:/i.test(item)) ??
            String(error?.message ?? "");
          reject(new Error(line.replace(/^ERROR:\s*/i, "").trim() || "yt-dlp 执行失败"));
          return;
        }

        resolve(output);
      },
    );
  });
}

// ── YouTube 搜索 ────────────────────────────────────────────────────────

/** 流式读取搜索结果页，找到 ytInitialData 的 JSON 就停止下载。 */
async function fetchSearchData(url: string): Promise<string> {
  let response: Response;
  try {
    response = await appFetch(
      url,
      {
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
          "sec-fetch-mode": "navigate",
          "sec-fetch-site": "none",
          "upgrade-insecure-requests": "1",
        },
      },
      20000,
    );
  } catch {
    throw new Error("无法连接 YouTube，请检查网络或代理");
  }

  if (!response.ok) throw new Error(`搜索服务返回 ${response.status}`);
  if (!response.body) throw new Error("搜索服务没有返回内容");

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let text = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    text += decoder.decode(value, { stream: true });
    if (text.length > MAX_SEARCH_BYTES) break;

    const exact = text.indexOf("var ytInitialData = ");
    const marker = exact >= 0 ? exact : text.indexOf("ytInitialData");
    if (marker < 0) continue;

    const brace = text.indexOf("{", marker);
    if (brace < 0) continue;

    const end = findJsonEnd(text, brace);
    if (end > 0) {
      void reader.cancel().catch(() => undefined);
      return text.slice(brace, end + 1);
    }
  }

  throw new Error("搜索页结构已变化，暂时无法解析结果");
}

/** 递归收集 videoRenderer 节点。 */
function collectVideos(node: unknown, out: OnlineTrack[], seen: Set<string>, limit: number): void {
  if (out.length >= limit) return;

  if (Array.isArray(node)) {
    for (const item of node) collectVideos(item, out, seen, limit);
    return;
  }

  const record = asRecord(node);
  if (!record) return;

  const video = asRecord(record.videoRenderer);
  if (video) {
    const id = typeof video.videoId === "string" ? video.videoId : "";
    const title = runsText(video.title);
    const duration = runsText(video.lengthText);

    if (id && title && duration && !seen.has(id)) {
      seen.add(id);

      let thumbnail = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
      const thumbnails = asRecord(video.thumbnail)?.thumbnails;
      if (Array.isArray(thumbnails) && thumbnails.length > 0) {
        const last = asRecord(thumbnails[thumbnails.length - 1]);
        if (last && typeof last.url === "string") thumbnail = last.url;
      }

      out.push({
        id,
        source: "youtube",
        title,
        author: runsText(video.ownerText) || runsText(video.longBylineText) || "YouTube",
        duration,
        thumbnail,
        url: `https://www.youtube.com/watch?v=${id}`,
      });
    }
  }

  for (const value of Object.values(record)) collectVideos(value, out, seen, limit);
}

/** 搜索 YouTube，返回可播放 / 可下载的结果。 */
async function searchYouTube(query: string): Promise<OnlineTrack[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
  const json = await fetchSearchData(url);

  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("搜索结果解析失败，请重试");
  }

  const results: OnlineTrack[] = [];
  collectVideos(data, results, new Set<string>(), SEARCH_LIMIT);
  return results;
}

// ── yt-dlp 搜索（Bilibili / SoundCloud）────────────────────────────────

const YTDLP_SEARCH_PREFIX: Record<OnlineProvider, string> = {
  youtube: "ytsearch",
  bilibili: "bilisearch",
  soundcloud: "scsearch",
};

async function searchWithYtDlp(
  provider: OnlineProvider,
  query: string,
  autoInstall: boolean,
): Promise<OnlineTrack[]> {
  let tool = await getToolPath("yt-dlp");
  if (!tool) {
    if (!autoInstall) throw new Error("yt-dlp 未安装");
    const installed = await ensureTool("yt-dlp");
    if (!installed.ok) throw new Error(`需要 yt-dlp：${installed.error}`);
    tool = await getToolPath("yt-dlp");
  }
  if (!tool) throw new Error("需要 yt-dlp 才能搜索该来源");

  const prefix = YTDLP_SEARCH_PREFIX[provider];
  const stdout = await runYtDlp(
    tool,
    ["--flat-playlist", "-j", "--no-warnings", `${prefix}${SEARCH_LIMIT}:${query}`],
    120000,
  );

  const results: OnlineTrack[] = [];
  const seen = new Set<string>();

  for (const line of stdout.split(/\r?\n/)) {
    if (results.length >= SEARCH_LIMIT) break;
    if (!line.trim().startsWith("{")) continue;

    let data: Record<string, unknown> | null = null;
    try {
      data = asRecord(JSON.parse(line));
    } catch {
      continue;
    }
    if (!data) continue;

    const title = typeof data.title === "string" ? data.title : "";
    const webpage =
      (typeof data.webpage_url === "string" && data.webpage_url) ||
      (typeof data.url === "string" && data.url) ||
      "";
    const id =
      typeof data.id === "string" || typeof data.id === "number" ? String(data.id) : webpage;

    if (!title || !webpage || !id || seen.has(id)) continue;
    seen.add(id);

    let thumbnail = typeof data.thumbnail === "string" ? data.thumbnail : "";
    if (!thumbnail && Array.isArray(data.thumbnails)) {
      const last = asRecord(data.thumbnails[data.thumbnails.length - 1]);
      if (last && typeof last.url === "string") thumbnail = last.url;
    }

    const durationSeconds = Number(data.duration ?? 0);
    const duration =
      Number.isFinite(durationSeconds) && durationSeconds > 0
        ? formatDuration(durationSeconds)
        : "";

    results.push({
      id,
      source: provider,
      title,
      author:
        (typeof data.uploader === "string" && data.uploader) ||
        (typeof data.channel === "string" && data.channel) ||
        (typeof data.creator === "string" && data.creator) ||
        provider,
      duration,
      thumbnail,
      url: webpage,
    });
  }

  return results;
}

// ── 搜索入口 ────────────────────────────────────────────────────────────

function decodeHtml(text: string): string {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Bilibili 公开搜索接口；带随机 buvid3，通常不需要登录。 */
async function searchBilibili(query: string): Promise<OnlineTrack[]> {
  const url =
    "https://api.bilibili.com/x/web-interface/search/type" +
    `?search_type=video&keyword=${encodeURIComponent(query)}&page=1`;

  const response = await appFetch(
    url,
    {
      headers: {
        "user-agent": USER_AGENT,
        referer: "https://www.bilibili.com/",
        cookie: `buvid3=${randomUUID()}infoc`,
        accept: "application/json",
      },
    },
    20000,
  );
  if (!response.ok) throw new Error(`Bilibili 搜索失败（${response.status}）`);

  const data = (await response.json()) as {
    code?: number;
    message?: string;
    data?: { result?: Array<Record<string, unknown>> };
  };
  if (data.code !== 0) {
    throw new Error(`Bilibili 搜索失败（${data.code ?? "?"}）：${data.message ?? ""}`);
  }

  const results: OnlineTrack[] = [];
  for (const item of data.data?.result ?? []) {
    const bvid = typeof item.bvid === "string" ? item.bvid : "";
    const aid = typeof item.aid === "number" ? item.aid : 0;
    const webpage = bvid
      ? `https://www.bilibili.com/video/${bvid}`
      : aid
        ? `https://www.bilibili.com/video/av${aid}`
        : "";
    const title = typeof item.title === "string" ? decodeHtml(item.title) : "";
    if (!webpage || !title) continue;

    const rawPic = typeof item.pic === "string" ? item.pic : "";
    results.push({
      id: bvid || String(aid),
      source: "bilibili",
      title,
      author: typeof item.author === "string" ? item.author : "Bilibili",
      duration: typeof item.duration === "string" ? item.duration : "",
      thumbnail: rawPic.startsWith("//") ? `https:${rawPic}` : rawPic,
      url: webpage,
    });
    if (results.length >= SEARCH_LIMIT) break;
  }

  return results;
}

function friendlySearchError(provider: OnlineProvider, message: string): string {
  if (provider === "bilibili" && /412|precondition failed/i.test(message)) {
    return "Bilibili 拒绝了搜索请求（可能需要登录 Cookie，或当前网络不可用）";
  }
  if (provider === "soundcloud" && /timed out|timeout|proxy|connect/i.test(message)) {
    return "SoundCloud 搜索超时，请检查网络或代理";
  }
  if (/sign in to confirm|not a bot/i.test(message)) {
    return "该来源要求登录验证，请更换网络或代理后重试";
  }
  return message;
}

export async function searchOnline(
  query: string,
  provider: OnlineProvider,
): Promise<OnlineSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) return { ok: false, error: "请输入搜索关键词" };

  try {
    let results: OnlineTrack[];

    if (provider === "youtube") {
      try {
        results = await searchYouTube(trimmed);
      } catch (htmlError) {
        // 搜索页结构变化时，若本机已有 yt-dlp 则改用它。
        try {
          results = await searchWithYtDlp("youtube", trimmed, false);
        } catch {
          throw htmlError;
        }
      }
    } else if (provider === "bilibili") {
      try {
        results = await searchBilibili(trimmed);
      } catch (apiError) {
        // 接口被限制时再退回 yt-dlp。
        try {
          results = await searchWithYtDlp("bilibili", trimmed, true);
        } catch {
          throw apiError;
        }
      }
    } else {
      results = await searchWithYtDlp(provider, trimmed, true);
    }

    await writeLog("INFO", "在线搜索", `${provider} / ${trimmed} → ${results.length} 个结果`);
    return { ok: true, results };
  } catch (error) {
    const message = error instanceof Error ? error.message : "搜索失败";
    await writeLog("ERROR", "在线搜索失败", `${provider} / ${trimmed}：${message}`);
    return { ok: false, error: friendlySearchError(provider, message) };
  }
}

// ── 音频流解析 ──────────────────────────────────────────────────────────

interface ResolvedAudio {
  url: string;
  mimeType: string;
  ext: string;
  title: string;
  author: string;
  duration: number;
  /** yt-dlp 的协议标记，例如 https / m3u8_native；用于判断是否需要 ffmpeg。 */
  protocol: string;
  /** 请求音频流时需要附带的头（不同来源要求不同的 UA）。 */
  headers: Record<string, string>;
}

function mimeToExtension(mimeType: string): string {
  if (mimeType.includes("mp4")) return ".m4a";
  if (mimeType.includes("webm")) return ".webm";
  if (mimeType.includes("mpeg")) return ".mp3";
  return ".m4a";
}

function extensionToMime(extension: string): string {
  if (extension === ".mp4" || extension === ".m4a") return "audio/mp4";
  if (extension === ".webm") return "audio/webm";
  if (extension === ".mp3") return "audio/mpeg";
  return "audio/mp4";
}

/** 首选方案：youtubei player 的 ANDROID_VR 客户端，通常直接返回可播放地址。 */
async function resolveFromYouTubei(videoId: string): Promise<ResolvedAudio> {
  const key = youtubeKey();
  if (!key) {
    throw new Error("未配置 YouTube API Key，跳过 youtubei");
  }

  const body = {
    context: {
      client: {
        clientName: "ANDROID_VR",
        clientVersion: "1.60.19",
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        osName: "Android",
        osVersion: "12",
        androidSdkVersion: 32,
        hl: "en",
        gl: "US",
      },
    },
    videoId,
    contentCheckOk: true,
    racyCheckOk: true,
  };

  let response: Response;
  try {
    response = await appFetch(
      `https://www.youtube.com/youtubei/v1/player?key=${key}&prettyPrint=false`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": PLAYER_UA,
          "accept-language": "en-US,en;q=0.9",
        },
        body: JSON.stringify(body),
      },
      20000,
    );
  } catch {
    throw new Error("无法连接 YouTube，请检查网络或代理");
  }

  if (!response.ok) throw new Error(`解析音频失败（${response.status}）`);

  const data = (await response.json()) as Record<string, unknown>;
  const playability = asRecord(data.playabilityStatus);
  const status = playability && typeof playability.status === "string" ? playability.status : "OK";
  if (status !== "OK") {
    const reason = playability && typeof playability.reason === "string" ? playability.reason : "";
    throw new Error(reason || `该内容不可播放（${status}）`);
  }

  const streaming = asRecord(data.streamingData);
  const rawFormats =
    streaming && Array.isArray(streaming.adaptiveFormats) ? streaming.adaptiveFormats : [];
  const formats = rawFormats
    .map((item) => asRecord(item))
    .filter(
      (item): item is Record<string, unknown> =>
        item !== null &&
        typeof item.url === "string" &&
        typeof item.mimeType === "string" &&
        item.mimeType.startsWith("audio/"),
    );

  if (formats.length === 0) {
    throw new Error("没有可用的音频流，可能是直播或受版权限制");
  }

  const ffmpeg = await getToolPath("ffmpeg");
  const mp4Formats = formats.filter((item) => String(item.mimeType).includes("mp4"));
  const candidates = ffmpeg || mp4Formats.length === 0 ? formats : mp4Formats;
  candidates.sort((left, right) => Number(right.bitrate ?? 0) - Number(left.bitrate ?? 0));

  const chosen = candidates[0];
  const details = asRecord(data.videoDetails);

  return {
    url: String(chosen.url),
    mimeType: String(chosen.mimeType),
    ext: mimeToExtension(String(chosen.mimeType)),
    title: details && typeof details.title === "string" ? details.title : "",
    author: details && typeof details.author === "string" ? details.author : "",
    duration: details ? Number(details.lengthSeconds ?? 0) : 0,
    protocol: "https",
    headers: { "user-agent": PLAYER_UA },
  };
}

/** 用 yt-dlp 解析任意来源的音频地址与元数据。 */
async function resolveWithYtDlp(url: string): Promise<ResolvedAudio | null> {
  const tool = await getToolPath("yt-dlp");
  if (!tool) return null;

  const stdout = await runYtDlp(
    tool,
    [
      "-j",
      // 优先选择可直接访问的 progressive 音频，避免 SoundCloud 等来源返回 m3u8 清单。
      "-f",
      "bestaudio[protocol^=http]/bestaudio/best",
      "--no-playlist",
      "--no-warnings",
      url,
    ],
    90000,
  );

  const data = asRecord(JSON.parse(stdout));
  if (!data) throw new Error("yt-dlp 返回的数据无法解析");

  let direct = typeof data.url === "string" ? data.url : "";
  let extension = typeof data.ext === "string" ? `.${data.ext}` : "";

  if (!direct && Array.isArray(data.formats)) {
    const formats = data.formats
      .map((item) => asRecord(item))
      .filter(
        (item): item is Record<string, unknown> =>
          item !== null &&
          typeof item.url === "string" &&
          (item.acodec === undefined || item.acodec !== "none"),
      );
    const last = formats[formats.length - 1];
    if (last) {
      direct = String(last.url);
      extension = typeof last.ext === "string" ? `.${last.ext}` : extension;
    }
  }

  if (!direct) throw new Error("yt-dlp 没有找到可播放的音频流");

  const resolvedExtension = extension || ".m4a";
  const headers: Record<string, string> = { "user-agent": USER_AGENT };
  // 部分站点（Bilibili / SoundCloud）的直链需要对应 Referer，否则会 403。
  if (/bilibili\.com/i.test(url)) headers.referer = "https://www.bilibili.com/";
  else if (/soundcloud\.com/i.test(url)) headers.referer = "https://soundcloud.com/";

  const protocol =
    typeof data.protocol === "string"
      ? data.protocol
      : /\.m3u8(\?|$)/i.test(direct)
        ? "m3u8_native"
        : "https";

  return {
    url: direct,
    mimeType: extensionToMime(resolvedExtension),
    ext: resolvedExtension,
    title: typeof data.title === "string" ? data.title : "",
    author:
      (typeof data.uploader === "string" && data.uploader) ||
      (typeof data.channel === "string" && data.channel) ||
      "",
    duration: Number(data.duration ?? 0),
    protocol,
    headers,
  };
}

// ── 公共前端实例（仅 YouTube）───────────────────────────────────────────

/** 请求单个 Piped 实例。 */
async function fetchPiped(base: string, videoId: string): Promise<ResolvedAudio | null> {
  try {
    const response = await appFetch(
      `${base}/streams/${videoId}`,
      { headers: { accept: "application/json" } },
      6000,
    );
    if (!response.ok) return null;

    const data = (await response.json()) as Record<string, unknown>;
    const raw = Array.isArray(data.audioStreams) ? data.audioStreams : [];
    const formats = raw
      .map((item) => asRecord(item))
      .filter(
        (item): item is Record<string, unknown> =>
          item !== null && typeof item.url === "string",
      );
    if (formats.length === 0) return null;

    formats.sort((left, right) => Number(right.bitrate ?? 0) - Number(left.bitrate ?? 0));
    const chosen = formats[0];
    const mimeType = typeof chosen.mimeType === "string" ? chosen.mimeType : "audio/mp4";

    await writeLog("INFO", "在线解析备用源", `Piped ${base}`);
    return {
      url: String(chosen.url),
      mimeType,
      ext: mimeToExtension(mimeType),
      title: typeof data.title === "string" ? data.title : "",
      author: typeof data.uploader === "string" ? data.uploader : "",
      duration: Number(data.duration ?? 0),
      protocol: "https",
      headers: { "user-agent": USER_AGENT },
    };
  } catch {
    return null;
  }
}

/** 请求单个 Invidious 实例。 */
async function fetchInvidious(base: string, videoId: string): Promise<ResolvedAudio | null> {
  try {
    const response = await appFetch(
      `${base}/api/v1/videos/${videoId}`,
      { headers: { accept: "application/json" } },
      6000,
    );
    if (!response.ok) return null;

    const data = (await response.json()) as Record<string, unknown>;
    const raw = Array.isArray(data.adaptiveFormats) ? data.adaptiveFormats : [];
    const formats = raw
      .map((item) => asRecord(item))
      .filter(
        (item): item is Record<string, unknown> =>
          item !== null &&
          typeof item.url === "string" &&
          typeof item.type === "string" &&
          item.type.startsWith("audio/"),
      );
    if (formats.length === 0) return null;

    formats.sort((left, right) => Number(right.bitrate ?? 0) - Number(left.bitrate ?? 0));
    const chosen = formats[0];
    const mimeType = String(chosen.type).split(";")[0].trim();

    await writeLog("INFO", "在线解析备用源", `Invidious ${base}`);
    return {
      url: String(chosen.url),
      mimeType,
      ext: mimeToExtension(mimeType),
      title: typeof data.title === "string" ? data.title : "",
      author: typeof data.author === "string" ? data.author : "",
      duration: Number(data.lengthSeconds ?? 0),
      protocol: "https",
      headers: { "user-agent": USER_AGENT },
    };
  } catch {
    return null;
  }
}

/** 并行请求所有备用实例，返回第一个成功的结果。 */
function firstResolved(tasks: Promise<ResolvedAudio | null>[]): Promise<ResolvedAudio | null> {
  return new Promise((resolve) => {
    let pending = tasks.length;
    if (pending === 0) {
      resolve(null);
      return;
    }

    for (const task of tasks) {
      task
        .then((value) => {
          if (value) resolve(value);
        })
        .catch(() => undefined)
        .finally(() => {
          pending -= 1;
          if (pending === 0) resolve(null);
        });
    }
  });
}

/** 解析音频：YouTube 直连 → yt-dlp → 公共前端实例。 */
async function resolveAudio(track: OnlineTrackRef): Promise<ResolvedAudio> {
  let reason = "";
  let ytdlpError = "";

  if (track.source === "youtube") {
    try {
      return await resolveFromYouTubei(track.id);
    } catch (error) {
      reason = error instanceof Error ? error.message : "";
      await writeLog("WARN", "YouTube 直连解析失败", `${track.id}：${reason}`);
    }
  }

  try {
    const ytdlp = await resolveWithYtDlp(track.url);
    if (ytdlp) return ytdlp;
  } catch (error) {
    ytdlpError = error instanceof Error ? error.message : "";
    await writeLog("WARN", "yt-dlp 解析失败", `${track.url}：${ytdlpError}`);
  }

  if (track.source === "youtube") {
    const fallback = await firstResolved([
      ...PIPED_INSTANCES.map((base) => fetchPiped(base, track.id)),
      ...INVIDIOUS_INSTANCES.map((base) => fetchInvidious(base, track.id)),
    ]);
    if (fallback) return fallback;

    if (/bot|登录|sign in/i.test(reason)) {
      throw new Error(
        "YouTube 要求登录验证，当前网络被限制。请更换网络或代理，或安装内置 yt-dlp 后重试",
      );
    }
    throw new Error(reason || "无法解析音频流，请稍后重试");
  }

  if (!(await getToolPath("yt-dlp"))) {
    throw new Error("需要 yt-dlp 才能解析该来源，请先在在线下载页面点击「安装 yt-dlp」");
  }
  throw new Error(ytdlpError || "无法解析该来源的音频流");
}

// ── ffmpeg ──────────────────────────────────────────────────────────────

/** 用 ffmpeg 把任意音频（含 HLS）转成 MP3。 */
function convertToMp3(
  ffmpeg: string,
  input: string,
  output: string,
  headers: Record<string, string> = {},
): Promise<void> {
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  if (headers["user-agent"]) args.push("-user_agent", headers["user-agent"]);
  if (headers.referer) args.push("-referer", headers.referer);
  args.push("-i", input, "-vn", "-acodec", "libmp3lame", "-q:a", "2", output);

  return new Promise<void>((resolve, reject) => {
    execFile(ffmpeg, args, { timeout: 300000, windowsHide: true }, (error) =>
      error ? reject(error) : resolve(),
    );
  });
}

// ── 本地试听代理 ────────────────────────────────────────────────────────

type StreamEntry =
  | { kind: "remote"; url: string; headers: Record<string, string> }
  | { kind: "hls"; url: string; headers: Record<string, string> };

const streams = new Map<string, StreamEntry>();
let streamServer: http.Server | null = null;
let streamPort = 0;

async function handleStream(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
  const token = (request.url ?? "").replace(/^\/s\//, "").split("?")[0];
  const entry = streams.get(token);

  if (!entry) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("stream not found");
    return;
  }

  // HLS 清单不能直接交给 <audio>，用 ffmpeg 实时转成 MP3 再推给页面。
  if (entry.kind === "hls") {
    const ffmpeg = await getToolPath("ffmpeg");
    if (!ffmpeg) {
      response.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
      response.end("ffmpeg required for HLS preview");
      return;
    }

    const args = ["-hide_banner", "-loglevel", "error"];
    if (entry.headers["user-agent"]) args.push("-user_agent", entry.headers["user-agent"]);
    if (entry.headers.referer) args.push("-referer", entry.headers.referer);
    args.push(
      "-i",
      entry.url,
      "-vn",
      "-acodec",
      "libmp3lame",
      "-q:a",
      "2",
      "-f",
      "mp3",
      "pipe:1",
    );

    response.writeHead(200, { "content-type": "audio/mpeg", "cache-control": "no-store" });
    const proc = spawn(ffmpeg, args, { windowsHide: true });
    proc.stdout.pipe(response);
    proc.stderr.on("data", (chunk) => {
      const text = String(chunk).trim();
      if (text) void writeLog("WARN", "HLS 试听", text.slice(0, 200));
    });
    proc.on("error", () => response.destroy());
    response.on("close", () => {
      if (!proc.killed) proc.kill();
    });
    return;
  }

  const headers: Record<string, string> = { ...entry.headers };
  if (typeof request.headers.range === "string") headers.range = request.headers.range;

  const controller = new AbortController();
  request.on("close", () => controller.abort());

  try {
    const upstream = await appFetch(
      entry.url,
      { headers, signal: controller.signal },
      10 * 60 * 1000,
    );
    const out: Record<string, string> = {
      "content-type": upstream.headers.get("content-type") ?? "audio/webm",
      "accept-ranges": "bytes",
      "cache-control": "no-store",
    };
    const length = upstream.headers.get("content-length");
    const range = upstream.headers.get("content-range");
    if (length) out["content-length"] = length;
    if (range) out["content-range"] = range;

    response.writeHead(upstream.status, out);

    if (!upstream.body) {
      response.end();
      return;
    }

    const stream = Readable.fromWeb(
      upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0],
    );
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  } catch (error) {
    if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    response.end("stream error");
    if (!controller.signal.aborted) {
      await writeLog("WARN", "在线试听代理失败", String(error));
    }
  }
}

/** 启动（或复用）本地代理服务器，返回端口。 */
async function ensureStreamServer(): Promise<number> {
  if (streamServer && streamPort > 0) return streamPort;

  streamServer = http.createServer((request, response) => {
    void handleStream(request, response);
  });

  await new Promise<void>((resolve, reject) => {
    streamServer!.once("error", reject);
    streamServer!.listen(0, "127.0.0.1", () => resolve());
  });

  const address = streamServer.address() as AddressInfo | null;
  streamPort = address ? address.port : 0;
  if (streamPort <= 0) throw new Error("无法启动本地试听服务");

  await writeLog("INFO", "在线试听服务", `127.0.0.1:${streamPort}`);
  return streamPort;
}

// ── 对外接口 ────────────────────────────────────────────────────────────

/** 为试听准备一个本地代理地址。 */
export async function preparePreview(track: OnlineTrackRef): Promise<OnlineStreamResult> {
  try {
    const audio = await resolveAudio(track);
    const hls = isHls(audio);
    if (hls && !(await getToolPath("ffmpeg"))) {
      return {
        ok: false,
        error: "该来源是 HLS 流，需要 ffmpeg 才能试听；请先在在线页面下载 ffmpeg，或直接下载",
      };
    }

    const port = await ensureStreamServer();
    const token = randomUUID();

    streams.set(
      token,
      hls
        ? { kind: "hls", url: audio.url, headers: audio.headers }
        : { kind: "remote", url: audio.url, headers: audio.headers },
    );
    while (streams.size > 40) {
      const oldest = streams.keys().next().value;
      if (!oldest) break;
      streams.delete(oldest);
    }

    return {
      ok: true,
      streamUrl: `http://127.0.0.1:${port}/s/${token}`,
      title: audio.title,
      author: audio.author,
      duration: audio.duration,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "试听失败";
    await writeLog("WARN", "在线试听失败", `${track.url}：${message}`);
    return { ok: false, error: message };
  }
}

/** 下载在线音频，优先转成 MP3，并返回可加入播放列表的曲目。 */
export async function downloadOnlineTrack(
  track: OnlineTrackRef,
  fallbackTitle: string,
): Promise<DownloadResult> {
  let partial = "";

  try {
    const audio = await resolveAudio(track);
    const directory = downloadDirectory();
    await mkdir(directory, { recursive: true });

    const base = safeFileName(audio.title || fallbackTitle || "在线音频");
    const hls = isHls(audio);
    let finalPath = "";

    if (hls) {
      let ffmpeg = await getToolPath("ffmpeg");
      if (!ffmpeg) {
        const installed = await ensureTool("ffmpeg");
        if (!installed.ok) {
          return {
            ok: false,
            error: `该来源是 HLS 流，需要 ffmpeg 转成 MP3：${installed.error}`,
          };
        }
        ffmpeg = await getToolPath("ffmpeg");
      }
      if (!ffmpeg) return { ok: false, error: "需要 ffmpeg 才能处理该来源的 HLS 音频" };

      broadcastDownloadProgress(0);
      const mp3Path = await uniqueFilePath(directory, base, ".mp3");
      try {
        await convertToMp3(ffmpeg, audio.url, mp3Path, audio.headers);
      } catch {
        await rm(mp3Path, { force: true }).catch(() => undefined);
        throw new Error("HLS 音频转换失败，请检查 ffmpeg 或网络");
      }
      finalPath = mp3Path;
    } else {
      partial = path.join(directory, `.${base}-${Date.now()}.part`);
      const received = await downloadToFile(
        audio.url,
        audio.headers,
        partial,
        broadcastDownloadProgress,
      );
      if (received <= 0) throw new Error("下载到的文件为空");

      const head = await readHead(partial);
      if (!isAudioHead(head)) {
        throw new Error("下载到的内容不是音频（可能需要登录或链接已失效）");
      }

      let ffmpeg = await getToolPath("ffmpeg");
      if (!ffmpeg && audio.ext !== ".mp3") {
        const installed = await ensureTool("ffmpeg");
        if (installed.ok) ffmpeg = await getToolPath("ffmpeg");
      }

      if (ffmpeg && audio.ext !== ".mp3") {
        const mp3Path = await uniqueFilePath(directory, base, ".mp3");
        try {
          await convertToMp3(ffmpeg, partial, mp3Path);
          finalPath = mp3Path;
          await rm(partial, { force: true });
        } catch (error) {
          await rm(mp3Path, { force: true }).catch(() => undefined);
          await writeLog("WARN", "MP3 转换失败", String(error));
        }
      }

      if (!finalPath) {
        finalPath = await uniqueFilePath(directory, base, audio.ext);
        await rename(partial, finalPath);
      }
    }

    broadcastDownloadProgress(100);

    const described = await describeTrack(finalPath);
    if ("reason" in described) {
      await rm(finalPath, { force: true });
      return { ok: false, error: described.reason };
    }

    const size = (await stat(finalPath)).size;
    await writeLog(
      "INFO",
      "在线下载完成",
      `${audio.title || fallbackTitle} → ${finalPath}（${Math.max(1, Math.round(size / 1024))} KB）`,
    );
    return { ok: true, track: described };
  } catch (error) {
    if (partial) await rm(partial, { force: true }).catch(() => undefined);
    const message = error instanceof Error ? error.message : "下载失败";
    await writeLog("ERROR", "在线下载失败", `${track.url}：${message}`);
    return { ok: false, error: message };
  }
}
