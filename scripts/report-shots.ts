/**
 * 生成实验报告用的功能截图，输出到 assets/report/。
 *
 * 用法：bun run scripts/report-shots.ts
 * 依赖：bun run build 已执行；网络可用时在线搜索截图会展示真实结果，
 * 网络不可用时仍会截图并保留错误提示。
 */
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const electron = path.join(root, "node_modules/electron/dist/electron.exe");
const shotDir = path.join(root, "assets/report");
const samples = ["示例-音调A4.mp3", "示例-音调C5.wav", "示例-音调E5.ogg"].map((name) =>
  path.join(root, "assets/samples", name),
);

const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const userDataDir = path.join(tmpdir(), `adoplay-shots-${runId}`);
const downloadDir = path.join(tmpdir(), `adoplay-shots-downloads-${runId}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

await rm(userDataDir, { recursive: true, force: true });
await mkdir(userDataDir, { recursive: true });
await mkdir(shotDir, { recursive: true });

function killTree(pid: number): void {
  try {
    Bun.spawnSync(["taskkill", "/T", "/F", "/PID", String(pid)], {
      stdout: "ignore",
      stderr: "ignore",
    });
  } catch {
    // 已退出。
  }
}

interface PageTarget {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

const port = 9600 + Math.floor(Math.random() * 200);
const childEnv: Record<string, string | undefined> = {
  ...process.env,
  ADOPLAY_USER_DATA: userDataDir,
  ADOPLAY_DOWNLOAD_DIR: downloadDir,
  ADOPLAY_GOOGLE_CLIENT_ID: "",
  ADOPLAY_GOOGLE_CLIENT_SECRET: "",
  ADOPLAY_GITHUB_CLIENT_ID: "",
};
delete childEnv.ELECTRON_RUN_AS_NODE;

const child = Bun.spawn([electron, ".", ...samples, `--remote-debugging-port=${port}`], {
  cwd: root,
  stdout: "pipe",
  stderr: "pipe",
  env: childEnv,
});

async function findPage(): Promise<PageTarget | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = (await response.json()) as PageTarget[];
    return targets.find((target) => target.type === "page" && target.url.includes("index.html")) ?? null;
  } catch {
    return null;
  }
}

let page: PageTarget | null = null;
for (let attempt = 0; attempt < 240 && !page; attempt += 1) {
  page = await findPage();
  if (!page) await sleep(250);
}
if (!page) {
  child.kill();
  throw new Error(`无法连接调试端口 ${port}`);
}

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise<void>((resolve, reject) => {
  socket.addEventListener("open", () => resolve());
  socket.addEventListener("error", () => reject(new Error("CDP 连接失败")));
});

let messageId = 0;
const pending = new Map<number, (value: Record<string, unknown>) => void>();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(String(event.data)) as {
    id?: number;
    result?: Record<string, unknown>;
  };
  if (typeof message.id === "number" && message.result) {
    pending.get(message.id)?.(message.result);
    pending.delete(message.id);
  }
});

function send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  messageId += 1;
  const id = messageId;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

await send("Runtime.enable");
await send("Page.enable");

async function evaluate(script: string): Promise<unknown> {
  const result = await send("Runtime.evaluate", {
    expression: script,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return (result.result as { value?: unknown } | undefined)?.value;
}

const text = async (id: string) =>
  String(await evaluate(`document.getElementById("${id}").textContent.trim()`));

async function waitForText(id: string, expected: string, attempts = 60): Promise<string> {
  let value = "";
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    value = await text(id);
    if (value === expected) return value;
    await sleep(200);
  }
  return value;
}

async function shot(name: string): Promise<void> {
  const result = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  if (typeof result.data !== "string") return;
  await Bun.write(path.join(shotDir, name), Buffer.from(result.data, "base64"));
  console.log(`截图：assets/report/${name}`);
}

async function click(selector: string): Promise<void> {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

async function search(provider: string, query: string, name: string): Promise<void> {
  await evaluate(
    `(() => { const s = document.getElementById("online-provider"); s.value = ${JSON.stringify(provider)};` +
      ` s.dispatchEvent(new Event("change", { bubbles: true }));` +
      ` const q = document.getElementById("online-query"); q.value = ${JSON.stringify(query)};` +
      ` q.dispatchEvent(new Event("input", { bubbles: true })); })()`,
  );
  await click("#btn-online-search");
  for (let attempt = 0; attempt < 160; attempt += 1) {
    const status = await text("online-status");
    if (status.includes("找到") || status.includes("失败") || status.includes("没有")) break;
    await sleep(200);
  }
  await sleep(1500);
  await shot(name);
}

await waitForText("track-count", "3 首");
// 等导入提示消失，避免截图里出现「已添加 3 首曲目」浮层。
await sleep(3200);
await shot("01-仪表盘.png");

await click('.nav-item[data-view="library"]');
await sleep(300);
await shot("02-本地曲库.png");

await click('.nav-item[data-view="playlist"]');
await sleep(300);
await shot("03-播放列表.png");

await click('.nav-item[data-view="online"]');
for (let attempt = 0; attempt < 30; attempt += 1) {
  const tools = await text("tool-ytdlp");
  if (!tools.includes("检测中")) break;
  await sleep(200);
}
await sleep(300);
await shot("04-在线下载.png");

await search("youtube", "lofi", "05-YouTube搜索.png");
await search("bilibili", "test", "06-Bilibili搜索.png");
await search("soundcloud", "lofi", "07-SoundCloud搜索.png");

await click("#btn-download");
await sleep(300);
await shot("08-直接链接下载.png");
await click("#btn-download-close");

await click('.nav-item[data-view="recognize"]');
await sleep(300);
await shot("09-识曲.png");

await click('.nav-item[data-view="settings"]');
await sleep(300);
await shot("10-设置-中文.png");

await evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "en"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(300);
await shot("11-设置-英文.png");

await evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "th"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(300);
await shot("12-设置-泰语.png");

await evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "zh"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(300);

await click("#btn-auth");
await sleep(300);
await shot("13-登录弹窗.png");
await click("#auth-cancel");

await click('.nav-item[data-view="playlist"]');
await sleep(300);
await evaluate('document.querySelector(\'#playlist li[data-index="0"]\').click()');
await sleep(2200);
await shot("14-播放中.png");

await send("Emulation.setDeviceMetricsOverride", {
  width: 1000,
  height: 600,
  deviceScaleFactor: 1,
  mobile: false,
});
await sleep(300);
await shot("15-窄窗口.png");
await send("Emulation.clearDeviceMetricsOverride");

socket.close();
killTree(child.pid);
child.kill();
await sleep(600);
console.log("完成：assets/report/");
