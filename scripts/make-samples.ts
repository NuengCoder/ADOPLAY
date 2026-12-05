/**
 * 生成示例音频素材（MP3 / WAV / OGG），用于验证多格式播放。
 * 用法：bun run scripts/make-samples.ts
 * 依赖：ffmpeg（已在 ntc 环境中可用）
 */
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const outDir = path.join(root, "assets/samples");

interface Sample {
  file: string;
  tone: string;
  frequency: number;
  duration: number;
  codec: string[];
}

const samples: Sample[] = [
  {
    file: "示例-音调A4.mp3",
    tone: "A4",
    frequency: 440,
    duration: 12,
    codec: ["-c:a", "libmp3lame", "-q:a", "4"],
  },
  {
    file: "示例-音调C5.wav",
    tone: "C5",
    frequency: 523.25,
    duration: 10,
    codec: ["-c:a", "pcm_s16le"],
  },
  {
    file: "示例-音调E5.ogg",
    tone: "E5",
    frequency: 659.25,
    duration: 8,
    codec: ["-c:a", "libvorbis", "-q:a", "5"],
  },
];

await mkdir(outDir, { recursive: true });

for (const sample of samples) {
  const target = path.join(outDir, sample.file);

  try {
    const info = await stat(target);
    if (info.size > 0) {
      console.log(`已存在，跳过：${sample.file}`);
      continue;
    }
  } catch {
    // 文件不存在，继续生成。
  }

  const fadeOut = sample.duration - 0.8;
  const filter = `afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeOut.toFixed(2)}:d=0.8,volume=0.5`;

  const proc = Bun.spawn(
    [
      "ffmpeg",
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${sample.frequency}:sample_rate=44100:duration=${sample.duration}`,
      "-af",
      filter,
      ...sample.codec,
      target,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );

  const code = await proc.exited;
  if (code !== 0) {
    console.error(`生成失败：${sample.file}\n${await new Response(proc.stderr).text()}`);
    process.exitCode = 1;
    continue;
  }

  console.log(`已生成：${sample.file}（${sample.tone}，${sample.duration} 秒）`);
}
