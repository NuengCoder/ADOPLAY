/**
 * 发布脚本：先由 electron-builder 生成 release/win-unpacked，
 * 再调用 Inno Setup 的 ISCC.exe 生成带图标的安装包。
 *
 * 用法：
 *   ntc ran release
 *   bun run scripts/release.ts
 *
 * 可用环境变量 INNO_SETUP_ISCC 指定 ISCC.exe 的路径；
 * 未指定时会依次查找 Inno Setup 6 的默认安装位置。
 */
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
process.chdir(root);

const version = (await Bun.file(path.join(root, "VERSION")).text()).trim() || "0.1.0";

async function run(command: string[], label: string): Promise<void> {
  console.log(`\n▶ ${label}\n  ${command.join(" ")}`);
  const child = Bun.spawn(command, {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
    env: process.env,
  });
  const code = await child.exited;
  if (code !== 0) throw new Error(`${label} 失败（退出码 ${code}）`);
}

function findIscc(): string {
  const candidates = [
    process.env.INNO_SETUP_ISCC,
    "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe",
    "C:\\Program Files\\Inno Setup 6\\ISCC.exe",
  ].filter((item): item is string => typeof item === "string" && item.length > 0);

  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      "找不到 Inno Setup 编译器 ISCC.exe。请安装 Inno Setup 6，" +
        "或用环境变量 INNO_SETUP_ISCC 指向 ISCC.exe 的完整路径。",
    );
  }
  return found;
}

console.log(`ADOPLAY 发布构建 ${version}`);

// ⓪ 尽量把 yt-dlp 放进安装包；下载失败不阻断发布，运行时仍会自动下载到用户目录。
try {
  await run([process.execPath, "run", "scripts/fetch-tools.ts", "--optional"], "准备内置 yt-dlp");
} catch (error) {
  console.warn(`跳过内置工具：${error instanceof Error ? error.message : String(error)}`);
}

// ① 目录版（.release/build-<时间>/win-unpacked）：安装包直接打包这个目录。
// 每次使用新的输出目录，避免与上一次的产物冲突（Windows 上目录可能被杀毒软件占用）。
const outputDir = path.join(root, ".release", `build-${Date.now()}`);
await run(
  [
    process.execPath,
    "x",
    "electron-builder",
    "--win",
    "--dir",
    `--config.directories.output=${outputDir}`,
  ],
  "electron-builder 目录打包",
);

const unpacked = path.join(outputDir, "win-unpacked", "ADOPLAY.exe");
if (!existsSync(unpacked)) {
  throw new Error(`没有找到打包产物：${unpacked}`);
}

// ② Inno Setup 安装包（release/ADOPLAY-<version>-setup.exe）。
const iscc = findIscc();
await run(
  [
    iscc,
    `/DMyAppVersion=${version}`,
    `/DWinUnpackedDir=${outputDir}\\win-unpacked`,
    "installer.iss",
  ],
  "Inno Setup 生成安装包",
);

const installer = path.join(root, "release", `ADOPLAY-${version}-setup.exe`);
console.log(`\n✅ 完成：${installer}`);
