/**
 * 端到端自检脚本：启动真实应用，通过 CDP 操作界面并断言关键行为。
 * 用法：bun run scripts/e2e.ts（需要先执行 bun run build）
 */
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const electron = path.join(root, "node_modules/electron/dist/electron.exe");
const samples = ["示例-音调A4.mp3", "示例-音调C5.wav", "示例-音调E5.ogg"].map((name) =>
  path.join(root, "assets/samples", name),
);
const port = 9333;

/** 默认启动开发版本；设置 ADOPLAY_EXE 可改为验证打包后的程序。 */
const packagedExe = process.env.ADOPLAY_EXE;
const command = packagedExe
  ? [path.resolve(root, packagedExe), ...samples, `--remote-debugging-port=${port}`]
  : [electron, ".", ...samples, `--remote-debugging-port=${port}`];

const child = Bun.spawn(command, { cwd: root, stdout: "pipe", stderr: "pipe" });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const checks: Check[] = [];
const runtimeErrors: string[] = [];

function check(name: string, ok: boolean, detail: string): void {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
}

interface PageTarget {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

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
for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
  page = await findPage();
  if (!page) await sleep(250);
}

if (!page) {
  console.error("无法连接调试端口，应用可能未启动");
  child.kill();
  process.exit(1);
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
    method?: string;
    result?: Record<string, unknown>;
    params?: { exceptionDetails?: { text?: string }; args?: { description?: string }[] };
  };

  if (message.method === "Runtime.exceptionThrown") {
    runtimeErrors.push(message.params?.exceptionDetails?.text ?? "未知异常");
  }

  if (message.method === "Runtime.consoleAPICalled") {
    const text = (message.params?.args ?? []).map((arg) => arg.description ?? "").join(" ");
    if (text.includes("ERROR")) runtimeErrors.push(text);
  }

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

await Bun.write(path.join(root, "docs/images/.gitkeep"), "");

/** 截图保存为实验报告使用的界面证据。 */
async function screenshot(name: string): Promise<void> {
  const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  const data = shot.data;
  if (typeof data !== "string") return;
  await Bun.write(path.join(root, "docs/images", name), Buffer.from(data, "base64"));
  console.log(`截图：docs/images/${name}`);
}

async function evaluate(script: string): Promise<unknown> {
  const result = await send("Runtime.evaluate", {
    expression: script,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(JSON.stringify(result.exceptionDetails));
  }
  return (result.result as { value?: unknown } | undefined)?.value;
}

const text = async (id: string) =>
  String(await evaluate(`document.getElementById("${id}").textContent.trim()`));
const disabled = (id: string) => evaluate(`document.getElementById("${id}").disabled`);

// 等待命令行传入的三首示例曲目加载完成
for (let attempt = 0; attempt < 40; attempt += 1) {
  const count = await text("track-count");
  if (count === "3 首") break;
  await sleep(250);
}

check("启动时加载示例曲目", (await text("track-count")) === "3 首", `列表数量：${await text("track-count")}`);
check("初始状态为停止", (await text("status-pill")) === "停止", `状态：${await text("status-pill")}`);
check("停止时可播放", (await disabled("btn-play")) === false, "播放按钮可用");
check("停止时不可暂停", (await disabled("btn-pause")) === true, "暂停按钮禁用");
await screenshot("界面-初始状态.png");

// 播放
await evaluate('document.getElementById("btn-play").click()');
await sleep(1800);
const playingStatus = await text("status-pill");
const currentTime = await evaluate('document.getElementById("audio").currentTime');
check("点击播放进入播放中", playingStatus === "播放中", `状态：${playingStatus}`);
check("播放位置前进", typeof currentTime === "number" && currentTime > 0.5, `位置：${Number(currentTime).toFixed(2)} 秒`);
check("播放时进度条可用", (await disabled("progress")) === false, "进度条可用");
check("播放时暂停按钮可用", (await disabled("btn-pause")) === false, "暂停按钮可用");

// 暂停与续播
await evaluate('document.getElementById("btn-pause").click()');
const pausedTime = await evaluate('document.getElementById("audio").currentTime');
await sleep(600);
const pausedTimeAfter = await evaluate('document.getElementById("audio").currentTime');
check("暂停后状态为暂停", (await text("status-pill")) === "暂停", `状态：${await text("status-pill")}`);
check(
  "暂停后位置不再前进",
  Math.abs(Number(pausedTimeAfter) - Number(pausedTime)) < 0.05,
  `位置：${Number(pausedTimeAfter).toFixed(2)} 秒`,
);

await evaluate('document.getElementById("btn-play").click()');
await sleep(700);
check("恢复后回到播放中", (await text("status-pill")) === "播放中", `状态：${await text("status-pill")}`);
check(
  "恢复后从暂停位置继续",
  Number(await evaluate('document.getElementById("audio").currentTime')) >= Number(pausedTime) - 0.1,
  "续播位置正常",
);

// 音量与静音
await evaluate(
  '(() => { const v=document.getElementById("volume"); v.value="25"; v.dispatchEvent(new Event("input",{bubbles:true})); })()',
);
const volume = await evaluate('document.getElementById("audio").volume');
check("音量滑块生效", Math.abs(Number(volume) - 0.25) < 0.01, `音量：${volume}`);

await evaluate('document.getElementById("btn-mute").click()');
check("静音生效", (await evaluate('document.getElementById("audio").muted')) === true, "已静音");
await evaluate('document.getElementById("btn-mute").click()');
check("取消静音生效", (await evaluate('document.getElementById("audio").muted')) === false, "已恢复");

// 拖动进度条跳转
await evaluate(
  '(() => { const p=document.getElementById("progress"); p.value="600"; p.dispatchEvent(new Event("input",{bubbles:true})); p.dispatchEvent(new Event("change",{bubbles:true})); })()',
);
await sleep(400);
const seekRatio = await evaluate(
  'document.getElementById("audio").currentTime / document.getElementById("audio").duration',
);
check("进度跳转到 60%", Math.abs(Number(seekRatio) - 0.6) < 0.08, `实际比例：${Number(seekRatio).toFixed(2)}`);
await screenshot("界面-播放中.png");

// 播放结束自动下一首
const firstName = await text("now-name");
await evaluate('(() => { const a=document.getElementById("audio"); a.currentTime=a.duration-0.4; })()');
await sleep(2200);
const secondName = await text("now-name");
check("播放结束自动下一首", secondName !== firstName, `${firstName} → ${secondName}`);
check("自动下一首保持播放", (await text("status-pill")) === "播放中", `状态：${await text("status-pill")}`);

// 跳到最后一首并播放结束 → 回到停止
await evaluate('document.getElementById("btn-next").click()');
await sleep(300);
await evaluate('document.getElementById("btn-play").click()');
await sleep(500);
await evaluate('(() => { const a=document.getElementById("audio"); a.currentTime=a.duration-0.4; })()');
await sleep(2200);
check("列表末尾结束后回到停止", (await text("status-pill")) === "停止", `状态：${await text("status-pill")}`);
check("结束后时间归零", (await text("time-current")) === "00:00", `时间：${await text("time-current")}`);

// 停止按钮归零
await evaluate('document.getElementById("btn-play").click()');
await sleep(900);
await evaluate('document.getElementById("btn-stop").click()');
check("停止后时间归零", (await text("time-current")) === "00:00", `时间：${await text("time-current")}`);
check("停止后状态为停止", (await text("status-pill")) === "停止", `状态：${await text("status-pill")}`);

// 清空列表
await evaluate('document.getElementById("btn-clear").click()');
await sleep(300);
check("清空后回到空闲", (await text("status-pill")) === "空闲", `状态：${await text("status-pill")}`);
check("清空后列表为空", (await text("track-count")) === "0 首", `数量：${await text("track-count")}`);
check("清空后播放按钮禁用", (await disabled("btn-play")) === true, "播放按钮禁用");

// 空列表按空格：给出提示且不崩溃
await evaluate('document.body.dispatchEvent(new KeyboardEvent("keydown",{key:" ",bubbles:true}))');
await sleep(300);
check("空列表点击播放不会崩溃", (await text("status-pill")) === "空闲", `状态：${await text("status-pill")}`);
check("空列表给出提示", (await text("toast")).includes("播放列表为空"), `提示：${await text("toast")}`);

check("运行期间无未捕获异常", runtimeErrors.length === 0, runtimeErrors.join("; ") || "无异常");

socket.close();
child.kill();
await sleep(500);
try {
  Bun.spawnSync(["taskkill", "//T", "//F", "//PID", String(child.pid)], { stdout: "ignore", stderr: "ignore" });
} catch {
  // 进程已退出。
}

const failed = checks.filter((item) => !item.ok);
console.log(`\n共 ${checks.length} 项检查，失败 ${failed.length} 项`);
process.exit(failed.length === 0 ? 0 : 1);
