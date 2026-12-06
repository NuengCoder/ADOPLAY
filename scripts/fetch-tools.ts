/**
 * 下载内置工具到 assets/bin，供打包时通过 extraResources 复制到 resources/bin。
 *
 * 用法：
 *   bun run scripts/fetch-tools.ts              # 只下载 yt-dlp
 *   bun run scripts/fetch-tools.ts --ffmpeg     # 同时下载 ffmpeg（约 80MB）
 *   bun run scripts/fetch-tools.ts --optional   # 失败只警告，不阻断发布
 */
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const binDir = path.join(root, "assets", "bin");
const optional = process.argv.includes("--optional");
const withFfmpeg = process.argv.includes("--ffmpeg");

const tools = [
  {
    name: "yt-dlp.exe",
    url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
  },
  ...(withFfmpeg
    ? [
        {
          name: "ffmpeg.exe",
          url: "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-win32-x64",
        },
      ]
    : []),
];

async function exists(file: string): Promise<boolean> {
  try {
    // 小于 1MB 视为上次下载中断留下的残缺文件。
    return (await stat(file)).size > 1024 * 1024;
  } catch {
    return false;
  }
}

async function download(url: string, destination: string): Promise<void> {
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": "ADOPLAY-build" },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!response.body) throw new Error("服务器没有返回内容");

  const total = Number(response.headers.get("content-length") ?? 0);
  const partial = `${destination}.part`;
  await rm(partial, { force: true });
  const handle = Bun.file(partial).writer();
  let received = 0;
  let lastPercent = -1;

  try {
    for await (const chunk of response.body) {
      await handle.write(chunk);
      received += chunk.byteLength;
      if (total > 0) {
        const percent = Math.round((received / total) * 100);
        if (percent !== lastPercent) {
          lastPercent = percent;
          process.stdout.write(`\r  ${percent}%`);
        }
      }
    }
  } catch (error) {
    await handle.end();
    await rm(partial, { force: true });
    throw error;
  }

  await handle.end();

  if (total > 0 && received < total) {
    await rm(partial, { force: true });
    throw new Error("下载不完整，请重试");
  }

  await rename(partial, destination);
  process.stdout.write("\n");
}

await mkdir(binDir, { recursive: true });

let failed = false;
for (const tool of tools) {
  const destination = path.join(binDir, tool.name);
  if (await exists(destination)) {
    console.log(`✓ ${tool.name} 已存在`);
    continue;
  }

  console.log(`↓ ${tool.name}`);
  try {
    await download(tool.url, destination);
    console.log(`✓ ${tool.name}`);
  } catch (error) {
    failed = true;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`✗ ${tool.name}：${message}`);
    if (!optional) process.exitCode = 1;
  }
}

if (failed) {
  console.warn(
    optional
      ? "部分工具未下载；应用仍会在运行时自动下载到用户目录。"
      : "有工具下载失败，请检查网络后重试。",
  );
}
