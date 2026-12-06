/** 主进程日志：统一格式为「时间 级别 事件 详情」，写入配置目录下的 adoplay.log。 */
import { appendFile } from "node:fs/promises";
import path from "node:path";
import type { LogLevel } from "../shared/types";

let logFile = "";

/** 设置日志文件路径（启动时调用一次）。 */
export function initLogFile(directory: string): string {
  logFile = path.join(directory, "adoplay.log");
  return logFile;
}

export function logFilePath(): string {
  return logFile;
}

/** 把时间格式化为「2026-12-01 15:30:12」。 */
function timestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/** 追加一行日志：时间 级别 事件 详情。 */
export async function writeLog(level: LogLevel, event: string, detail = ""): Promise<void> {
  const line = `${timestamp()} ${level} ${event}${detail ? ` ${detail}` : ""}\n`;
  process.stdout.write(line);
  if (!logFile) return;
  try {
    await appendFile(logFile, line, "utf8");
  } catch {
    // 日志写入失败不应影响播放器运行。
  }
}
