/**
 * 统一的主进程 HTTP 请求。
 *
 * 使用 Electron 的 `net.fetch`（Chromium 网络栈），它会自动使用系统代理、
 * 系统证书和 PAC 配置；Node 的全局 `fetch`（undici）不会，因此在用户设备上
 * 容易出现 `fetch failed` / 超时，尤其是 Google / GitHub 登录和 YouTube 请求。
 */
import { net } from "electron";

/** 带超时的 fetch；只等响应头，流式响应体不会被这个超时中断。 */
export async function appFetch(
  input: string,
  init: RequestInit = {},
  timeoutMs = 20000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await net.fetch(input, { ...init, signal: init.signal ?? controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** 把 fetch 异常转成可读、可本地化的错误文本。 */
export function fetchErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") return "请求超时，请检查网络或代理";
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    if (cause?.code) return `${error.message}（${cause.code}）`;
    return error.message;
  }
  return String(error);
}
