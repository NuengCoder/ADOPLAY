/**
 * 构建脚本：用 Bun 打包主进程、预加载脚本与渲染进程，并复制静态资源。
 * 用法：bun run build
 */
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const dist = path.join(root, "dist");

async function build(
  entry: string,
  outdir: string,
  target: "node" | "browser",
  format: "cjs" | "iife",
  naming?: string,
) {
  const result = await Bun.build({
    entrypoints: [path.join(root, entry)],
    outdir: path.join(dist, outdir),
    target,
    format,
    sourcemap: "linked",
    external: target === "node" ? ["electron"] : [],
    naming,
  });

  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error(`构建失败：${entry}`);
  }
}

await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, "renderer"), { recursive: true });

await build("src/main/main.ts", "main", "node", "cjs");
await build("src/main/preload.ts", "main", "node", "cjs");
await build("src/renderer/main.ts", "renderer", "browser", "iife", "renderer.js");

await cp(path.join(root, "src/renderer/index.html"), path.join(dist, "renderer/index.html"));
await cp(path.join(root, "src/renderer/styles.css"), path.join(dist, "renderer/styles.css"));

console.log("构建完成 → dist/");
