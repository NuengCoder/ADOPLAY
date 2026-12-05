/** 渲染进程日志：统一格式为「时间 级别 事件 详情」，同时写入日志文件。 */
import type { LogLevel } from "../shared/types";

function timestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

export function log(level: LogLevel, event: string, detail = ""): void {
  const line = `${timestamp()} ${level} ${event}${detail ? ` ${detail}` : ""}`;

  if (level === "ERROR") console.error(line);
  else if (level === "WARN") console.warn(line);
  else console.log(line);

  try {
    window.adoplay?.log(level, event, detail);
  } catch {
    // 桥接不可用（例如普通浏览器中调试）时只输出到控制台。
  }
}
