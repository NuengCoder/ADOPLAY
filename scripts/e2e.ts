/**
 * 端到端自检：启动真实应用，通过 CDP 操作界面并断言关键行为。
 *
 * 分三个阶段：
 *   A. 带示例文件启动，验证播放流程，并把音量调到 35 后退出；
 *   B. 不带参数启动，验证播放列表、当前曲目与音量被恢复，再清空列表；
 *   C. 再次启动，验证清空后的列表与音量同样被记住。
 *
 * 用法：
 *   bun run scripts/e2e.ts                                  （开发版本）
 *   ADOPLAY_EXE=release/win-unpacked/ADOPLAY.exe bun run ... （打包版本）
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const electron = path.join(root, "node_modules/electron/dist/electron.exe");
const samples = ["示例-音调A4.mp3", "示例-音调C5.wav", "示例-音调E5.ogg"].map((name) =>
  path.join(root, "assets/samples", name),
);

/** 默认使用临时配置目录，避免本机已有设置影响自检；可用 ADOPLAY_USER_DATA 覆盖。 */
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const userDataDir = process.env.ADOPLAY_USER_DATA ?? path.join(tmpdir(), `adoplay-e2e-${runId}`);
const downloadDir = path.join(tmpdir(), `adoplay-e2e-downloads-${runId}`);
try {
  await rm(userDataDir, { recursive: true, force: true });
} catch {
  // 上一次的测试进程可能仍占用旧目录；每次使用新目录即可。
}
await mkdir(userDataDir, { recursive: true });

// 每次运行使用随机调试端口，避免上一次崩溃残留的进程抢占端口。
let nextPort = 9400 + Math.floor(Math.random() * 200);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 结束一个进程及其子进程（Windows 下必须用 /T，参数不能写成 //T）。 */
function killProcessTree(pid: number): void {
  try {
    Bun.spawnSync(["taskkill", "/T", "/F", "/PID", String(pid)], {
      stdout: "ignore",
      stderr: "ignore",
    });
  } catch {
    // 进程已退出。
  }
}

/** 打包版 / 便携版的子进程可能比启动器活得久，按镜像名兜底清理。 */
function killPackagedApp(): void {
  if (!process.env.ADOPLAY_EXE) return;
  try {
    Bun.spawnSync(["taskkill", "/F", "/IM", "ADOPLAY.exe"], {
      stdout: "ignore",
      stderr: "ignore",
    });
  } catch {
    // 没有残留进程。
  }
}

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

interface Session {
  evaluate(script: string): Promise<unknown>;
  text(id: string): Promise<string>;
  disabled(id: string): Promise<boolean>;
  volume(): Promise<number>;
  screenshot(name: string): Promise<void>;
  setViewport(width: number, height: number): Promise<void>;
  clearViewport(): Promise<void>;
  waitForText(id: string, expected: string, attempts?: number): Promise<string>;
  close(): Promise<void>;
  /** 关闭窗口并等待进程退出；超时返回 false。 */
  closeWindow(): Promise<boolean>;
}

async function launch(extraArgs: string[]): Promise<Session> {
  const port = nextPort;
  nextPort += 1;

  const packagedExe = process.env.ADOPLAY_EXE;
  const command = packagedExe
    ? [path.resolve(root, packagedExe), ...extraArgs, `--remote-debugging-port=${port}`]
    : [electron, ".", ...extraArgs, `--remote-debugging-port=${port}`];

  const child = Bun.spawn(command, {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      ADOPLAY_USER_DATA: userDataDir,
      ADOPLAY_DOWNLOAD_DIR: downloadDir,
      // 自检不依赖本机配置的 OAuth 凭据，保证「未配置」分支稳定。
      ADOPLAY_GOOGLE_CLIENT_ID: "",
      ADOPLAY_GOOGLE_CLIENT_SECRET: "",
      ADOPLAY_GITHUB_CLIENT_ID: "",
    },
  });

  async function findPage(): Promise<PageTarget | null> {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = (await response.json()) as PageTarget[];
      return (
        targets.find((target) => target.type === "page" && target.url.includes("index.html")) ??
        null
      );
    } catch {
      return null;
    }
  }

  let page: PageTarget | null = null;
  // 便携版首次启动需要先解压，等待时间放宽到 60 秒。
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
      method?: string;
      result?: Record<string, unknown>;
      params?: {
        exceptionDetails?: { text?: string };
        args?: { description?: string }[];
      };
    };

    if (message.method === "Runtime.exceptionThrown") {
      runtimeErrors.push(message.params?.exceptionDetails?.text ?? "未知异常");
    }

    if (message.method === "Runtime.consoleAPICalled") {
      const line = (message.params?.args ?? []).map((arg) => arg.description ?? "").join(" ");
      if (line.includes("ERROR")) runtimeErrors.push(line);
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

  return {
    evaluate,
    text,
    disabled: async (id) => (await evaluate(`document.getElementById("${id}").disabled`)) === true,
    volume: async () => Number(await evaluate('document.getElementById("audio").volume')),
    screenshot: async (name) => {
      const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
      if (typeof shot.data !== "string") return;
      await Bun.write(path.join(root, "docs/images", name), Buffer.from(shot.data, "base64"));
      console.log(`截图：docs/images/${name}`);
    },
    setViewport: async (width, height) => {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
    },
    clearViewport: async () => {
      await send("Emulation.clearDeviceMetricsOverride");
    },
    waitForText: async (id, expected, attempts = 40) => {
      let value = "";
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        value = await text(id);
        if (value === expected) return value;
        await sleep(200);
      }
      return value;
    },
    closeWindow: async () => {
      const exited = child.exited.then(() => true);
      await send("Runtime.evaluate", { expression: "setTimeout(() => window.close(), 50)" });
      const closed = await Promise.race([exited, sleep(8000).then(() => false)]);
      socket.close();

      if (!closed) {
        killProcessTree(child.pid);
        child.kill();
        await sleep(500);
      }

      killPackagedApp();
      return closed;
    },
    close: async () => {
      socket.close();
      killProcessTree(child.pid);
      child.kill();
      await sleep(500);
      killPackagedApp();
      await sleep(400);
    },
  };
}

await Bun.write(path.join(root, "docs/images/.gitkeep"), "");

/** 把播放位置拖到结尾前 0.4 秒；时长为 0 时返回 false，避免测试崩溃。 */
async function seekNearEnd(session: Session): Promise<boolean> {
  const result = await session.evaluate(
    '(() => { const a = document.getElementById("audio");' +
      ' if (!Number.isFinite(a.duration) || a.duration <= 0) return false;' +
      ' a.currentTime = Math.max(a.duration - 0.4, 0); return true; })()',
  );
  return result === true;
}

// ── 阶段 A：播放流程 ──────────────────────────────────────────────────
const phaseA = await launch(samples);

await phaseA.waitForText("track-count", "3 首");
check("启动时加载示例曲目", (await phaseA.text("track-count")) === "3 首", "列表 3 首");
check("初始状态为停止", (await phaseA.text("status-pill")) === "停止", "状态：停止");
check("停止时可播放", (await phaseA.disabled("btn-play")) === false, "播放按钮可用");
check("停止时不可暂停", (await phaseA.disabled("btn-pause")) === true, "暂停按钮禁用");
await phaseA.screenshot("界面-初始状态.png");

// 左侧导航：四个页面都能点击切换
await phaseA.evaluate(`document.querySelector('.nav-item[data-view="library"]').click()`);
check(
  "导航切换到本地曲库",
  (await phaseA.evaluate('document.getElementById("view-library").hidden')) === false,
  "本地曲库可见",
);
await phaseA.evaluate(
  `(() => { const i=document.getElementById("library-filter"); i.value="C5"; i.dispatchEvent(new Event("input",{bubbles:true})); })()`,
);
check(
  "本地曲库关键词过滤",
  (await phaseA.text("library-count")) === "1 首",
  `过滤后：${await phaseA.text("library-count")}`,
);
await phaseA.evaluate(
  `(() => { const i=document.getElementById("library-filter"); i.value=""; i.dispatchEvent(new Event("input",{bubbles:true})); })()`,
);
await phaseA.evaluate(`document.querySelector('.nav-item[data-view="playlist"]').click()`);
check(
  "导航切换到播放列表",
  (await phaseA.evaluate('document.getElementById("view-playlist").hidden')) === false,
  "播放列表可见",
);
await phaseA.evaluate(`document.querySelector('.nav-item[data-view="online"]').click()`);
check(
  "导航切换到在线下载",
  (await phaseA.evaluate('document.getElementById("view-online").hidden')) === false,
  "在线下载可见",
);
await phaseA.evaluate('document.getElementById("btn-online-search").click()');
check(
  "空关键词给出提示",
  (await phaseA.text("online-status")).includes("请先输入关键词"),
  `提示：${await phaseA.text("online-status")}`,
);
check(
  "在线来源可选",
  (await phaseA.evaluate('document.getElementById("online-provider").options.length')) === 3,
  "YouTube / Bilibili / SoundCloud",
);
let toolText = await phaseA.text("tool-ytdlp");
for (let attempt = 0; attempt < 25 && toolText.includes("检测中"); attempt += 1) {
  await sleep(200);
  toolText = await phaseA.text("tool-ytdlp");
}
check(
  "显示内置工具状态",
  toolText.includes("yt-dlp") && !toolText.includes("检测中"),
  `工具状态：${toolText}`,
);

// 账号：注册 → 退出 → 登录
await phaseA.evaluate('document.getElementById("btn-auth").click()');
check(
  "打开登录弹窗",
  (await phaseA.evaluate('document.getElementById("auth-modal").hidden')) === false,
  "弹窗显示",
);
await phaseA.screenshot("登录弹窗.png");
check(
  "第三方登录按钮可点击",
  (await phaseA.evaluate('document.getElementById("auth-google").disabled')) === false,
  "Google 按钮可点击",
);
check(
  "登录按钮带品牌图标",
  (await phaseA.evaluate(
    'document.querySelectorAll("#auth-google svg, #auth-github svg").length',
  )) === 2,
  "Google / GitHub 图标",
);
await phaseA.evaluate('document.getElementById("auth-google").click()');
await sleep(400);
check(
  "未配置 OAuth 时给出提示",
  (await phaseA.text("auth-status")).includes("未配置"),
  `提示：${await phaseA.text("auth-status")}`,
);
await phaseA.evaluate('document.getElementById("auth-tab-signup").click()');
check("切换到注册", (await phaseA.text("auth-title")) === "注册", "标题：注册");
await phaseA.evaluate(
  `(() => {
    document.getElementById("auth-name").value = "E2E 用户";
    document.getElementById("auth-email").value = "e2e@adoplay.test";
    document.getElementById("auth-password").value = "secret123";
  })()`,
);
await phaseA.evaluate('document.getElementById("auth-submit").click()');
await sleep(700);
check(
  "邮箱注册成功",
  (await phaseA.text("account-name")) === "E2E 用户",
  `账号：${await phaseA.text("account-name")}`,
);
check(
  "注册后弹窗关闭",
  (await phaseA.evaluate('document.getElementById("auth-modal").hidden')) === true,
  "弹窗已关闭",
);
await phaseA.evaluate('document.getElementById("btn-logout").click()');
await sleep(300);
check(
  "退出登录",
  (await phaseA.evaluate('document.getElementById("btn-auth").hidden')) === false,
  "回到未登录状态",
);
check(
  "退出后隐藏账号卡片",
  (await phaseA.evaluate(
    'getComputedStyle(document.getElementById("account-user")).display',
  )) === "none",
  "账号卡片已隐藏",
);
await phaseA.evaluate('document.getElementById("btn-auth").click()');
await phaseA.evaluate(
  `(() => {
    document.getElementById("auth-email").value = "e2e@adoplay.test";
    document.getElementById("auth-password").value = "secret123";
  })()`,
);
await phaseA.evaluate('document.getElementById("auth-submit").click()');
await sleep(700);
check(
  "邮箱登录成功",
  (await phaseA.text("account-name")) === "E2E 用户",
  `账号：${await phaseA.text("account-name")}`,
);
check(
  "登录后隐藏登录按钮",
  (await phaseA.evaluate('getComputedStyle(document.getElementById("btn-auth")).display')) ===
    "none",
  "登录按钮已隐藏",
);
await phaseA.evaluate('document.getElementById("btn-logout").click()');
await sleep(300);

// 设置与 i18n
await phaseA.evaluate('document.querySelector(\'.nav-item[data-view="settings"]\').click()');
check(
  "设置页可见",
  (await phaseA.evaluate('document.getElementById("view-settings").hidden')) === false,
  "设置页显示",
);
check(
  "联系开发者入口",
  (await phaseA.evaluate(
    '!!document.getElementById("btn-contact-discord") && !!document.getElementById("btn-contact-github")',
  )) === true,
  "Discord / GitHub",
);
await phaseA.evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "en"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(250);
check(
  "切换到英文",
  (await phaseA.text("view-title")) === "Settings",
  `标题：${await phaseA.text("view-title")}`,
);
await phaseA.screenshot("界面-英文.png");
check(
  "导航同步英文",
  String(
    await phaseA.evaluate(
      'document.querySelector(\'.nav-item[data-view="dashboard"]\').textContent',
    ),
  ).includes("Dashboard"),
  "Dashboard",
);
await phaseA.evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "lo"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(250);
check(
  "切换到老挝语",
  (await phaseA.text("view-title")) === "ການຕັ້ງຄ່າ",
  `标题：${await phaseA.text("view-title")}`,
);
await phaseA.screenshot("界面-老挝语.png");
await phaseA.evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "vi"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(250);
check(
  "切换到越南语",
  (await phaseA.text("view-title")) === "Cài đặt",
  `标题：${await phaseA.text("view-title")}`,
);
await phaseA.screenshot("界面-越南语.png");
await phaseA.evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "th"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(250);
check(
  "切换到泰语",
  (await phaseA.text("view-title")) === "การตั้งค่า",
  `标题：${await phaseA.text("view-title")}`,
);
await phaseA.screenshot("界面-泰语.png");
await phaseA.evaluate(
  `(() => { const s = document.getElementById("setting-language"); s.value = "zh"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
);
await sleep(250);
check(
  "切回中文",
  (await phaseA.text("view-title")) === "设置",
  `标题：${await phaseA.text("view-title")}`,
);
await phaseA.evaluate('document.getElementById("btn-settings-save").click()');
await sleep(500);
check(
  "保存设置",
  (await phaseA.text("settings-status")).includes("设置已保存"),
  `状态：${await phaseA.text("settings-status")}`,
);

await phaseA.setViewport(1000, 600);
await sleep(300);
await phaseA.screenshot("界面-窄窗口.png");
check(
  "窄窗口无横向溢出",
  (await phaseA.evaluate("document.documentElement.scrollWidth > window.innerWidth")) === false,
  `scrollWidth=${await phaseA.evaluate("document.documentElement.scrollWidth")}`,
);
await phaseA.evaluate('document.querySelector(".sidebar").scrollTop = 9999');
await sleep(200);
await phaseA.screenshot("界面-窄窗口-账号.png");
check(
  "账号卡片无横向溢出",
  (await phaseA.evaluate(
    '(() => { const el = document.querySelector(".account-user, .account-guest"); return el ? el.scrollWidth > el.clientWidth + 1 : false; })()',
  )) === false,
  "account card",
);
await phaseA.clearViewport();

// 识曲页面
await phaseA.evaluate('document.querySelector(\'.nav-item[data-view="recognize"]\').click()');
check(
  "识曲页可见",
  (await phaseA.evaluate('document.getElementById("view-recognize").hidden')) === false,
  "识曲页显示",
);
check(
  "识曲按钮存在",
  (await phaseA.evaluate('!!document.getElementById("btn-recognize")')) === true,
  "按钮存在",
);

await phaseA.evaluate(`document.querySelector('.nav-item[data-view="dashboard"]').click()`);
check(
  "导航回到仪表盘",
  (await phaseA.evaluate('document.getElementById("view-dashboard").hidden')) === false,
  "仪表盘可见",
);

await phaseA.evaluate('document.getElementById("btn-play").click()');
await sleep(1800);
check("点击播放进入播放中", (await phaseA.text("status-pill")) === "播放中", "状态：播放中");
const position = Number(await phaseA.evaluate('document.getElementById("audio").currentTime'));
check("播放位置前进", position > 0.5, `位置：${position.toFixed(2)} 秒`);
check("播放时进度条可用", (await phaseA.disabled("progress")) === false, "进度条可用");
check("播放时暂停按钮可用", (await phaseA.disabled("btn-pause")) === false, "暂停按钮可用");

// 媒体控制（Media Session API）
check(
  "媒体控制可用",
  (await phaseA.evaluate('"mediaSession" in navigator')) === true,
  "navigator.mediaSession 存在",
);
const mediaTitle = String(
  await phaseA.evaluate('navigator.mediaSession.metadata?.title ?? ""'),
);
check("媒体控制更新曲目信息", mediaTitle === "示例-音调A4", `标题：${mediaTitle}`);
check(
  "媒体控制状态为播放",
  (await phaseA.evaluate("navigator.mediaSession.playbackState")) === "playing",
  "playbackState：playing",
);

await phaseA.evaluate('document.getElementById("btn-pause").click()');
const pausedAt = Number(await phaseA.evaluate('document.getElementById("audio").currentTime'));
await sleep(600);
const pausedAfter = Number(await phaseA.evaluate('document.getElementById("audio").currentTime'));
check("暂停后状态为暂停", (await phaseA.text("status-pill")) === "暂停", "状态：暂停");
check("暂停后位置不再前进", Math.abs(pausedAfter - pausedAt) < 0.05, `位置：${pausedAfter.toFixed(2)} 秒`);
check(
  "媒体控制状态为暂停",
  (await phaseA.evaluate("navigator.mediaSession.playbackState")) === "paused",
  "playbackState：paused",
);

await phaseA.evaluate('document.getElementById("btn-play").click()');
await sleep(700);
check("恢复后回到播放中", (await phaseA.text("status-pill")) === "播放中", "状态：播放中");
check(
  "恢复后从暂停位置继续",
  Number(await phaseA.evaluate('document.getElementById("audio").currentTime')) >= pausedAt - 0.1,
  "续播位置正常",
);

await phaseA.evaluate(
  '(() => { const v=document.getElementById("volume"); v.value="25"; v.dispatchEvent(new Event("input",{bubbles:true})); })()',
);
check("音量滑块生效", Math.abs((await phaseA.volume()) - 0.25) < 0.01, `音量：${await phaseA.volume()}`);

await phaseA.evaluate('document.getElementById("btn-mute").click()');
check("静音生效", (await phaseA.evaluate('document.getElementById("audio").muted')) === true, "已静音");
await phaseA.evaluate('document.getElementById("btn-mute").click()');
check("取消静音生效", (await phaseA.evaluate('document.getElementById("audio").muted')) === false, "已恢复");

await phaseA.evaluate(
  '(() => { const p=document.getElementById("progress"); p.value="600"; p.dispatchEvent(new Event("input",{bubbles:true})); p.dispatchEvent(new Event("change",{bubbles:true})); })()',
);
await sleep(400);
const ratio = Number(
  await phaseA.evaluate(
    'document.getElementById("audio").currentTime / document.getElementById("audio").duration',
  ),
);
check("进度跳转到 60%", Math.abs(ratio - 0.6) < 0.08, `实际比例：${ratio.toFixed(2)}`);
await phaseA.screenshot("界面-播放中.png");

// 普通模式（默认）：播放到结尾就停，不自动切歌
const firstName = await phaseA.text("now-name");
check(
  "默认播放模式为普通模式",
  (await phaseA.evaluate('document.getElementById("btn-repeat").dataset.mode')) === "normal",
  "模式：normal",
);
check("可定位到曲目结尾", await seekNearEnd(phaseA), "已跳到结尾前 0.4 秒");
await sleep(2200);
check(
  "普通模式播完停在当前曲目",
  (await phaseA.text("now-name")) === firstName,
  `当前：${await phaseA.text("now-name")}`,
);
check("普通模式播完回到停止", (await phaseA.text("status-pill")) === "停止", "状态：停止");
check("普通模式播完时间归零", (await phaseA.text("time-current")) === "00:00", "时间：00:00");

// 单击列表项直接播放（不需要双击）
await phaseA.evaluate(`document.querySelector('#playlist li[data-index="1"]').click()`);
await sleep(900);
const secondName = await phaseA.text("now-name");
check("单击列表项即可播放", secondName === "示例-音调C5", `当前：${secondName}`);
check("单击播放后状态为播放中", (await phaseA.text("status-pill")) === "播放中", "状态：播放中");
await phaseA.evaluate('document.getElementById("btn-stop").click()');
await sleep(300);

// 切到最后一首，验证普通模式在列表末尾同样停止
await phaseA.evaluate('document.getElementById("btn-next").click()');
await sleep(300);
const lastName = await phaseA.text("now-name");
check("下一首按钮切换到最后一首", lastName === "示例-音调E5", `当前：${lastName}`);
await phaseA.evaluate('document.getElementById("btn-play").click()');
await sleep(500);
check("可定位到最后一首结尾", await seekNearEnd(phaseA), "已跳到结尾前 0.4 秒");
await sleep(2200);
check("普通模式末尾播完回到停止", (await phaseA.text("status-pill")) === "停止", "状态：停止");

// 单曲循环
await phaseA.evaluate('document.getElementById("btn-repeat").click()');
check(
  "切换到单曲循环",
  (await phaseA.evaluate('document.getElementById("btn-repeat").dataset.mode')) === "one",
  "模式：单曲循环",
);
await phaseA.evaluate('document.getElementById("btn-play").click()');
await sleep(400);
check("可定位到单曲结尾", await seekNearEnd(phaseA), "已跳到结尾前 0.4 秒");
await sleep(2200);
check(
  "单曲循环保持同一首",
  (await phaseA.text("now-name")) === lastName && (await phaseA.text("status-pill")) === "播放中",
  `当前：${await phaseA.text("now-name")}`,
);

// 列表循环
await phaseA.evaluate('document.getElementById("btn-repeat").click()');
check(
  "切换到列表循环",
  (await phaseA.evaluate('document.getElementById("btn-repeat").dataset.mode')) === "all",
  "模式：列表循环",
);
check("可定位到列表最后一首结尾", await seekNearEnd(phaseA), "已跳到结尾前 0.4 秒");
await sleep(2200);
check(
  "列表循环回到第一首",
  (await phaseA.text("now-name")) === firstName && (await phaseA.text("status-pill")) === "播放中",
  `当前：${await phaseA.text("now-name")}`,
);
await phaseA.evaluate('document.getElementById("btn-stop").click()');
await sleep(300);

// 把音量设为 35，等待防抖保存后退出，供阶段 B 恢复
await phaseA.evaluate(
  '(() => { const v=document.getElementById("volume"); v.value="35"; v.dispatchEvent(new Event("input",{bubbles:true})); })()',
);
await sleep(900);
const lastTrackName = await phaseA.text("now-name");
check("退出前音量保存为 35", Math.abs((await phaseA.volume()) - 0.35) < 0.01, "音量：0.35");
await phaseA.close();

// ── 阶段 A2：留下一个可恢复的播放位置 ────────────────────────────────
const phaseA2 = await launch([]);
await phaseA2.waitForText("track-count", "3 首");
await phaseA2.evaluate('document.getElementById("btn-play").click()');
await sleep(500);
await phaseA2.evaluate('document.getElementById("btn-pause").click()');
await sleep(200);
// 暂停状态下定位，位置不会被继续播放推着走。
await phaseA2.evaluate(
  '(() => { const p=document.getElementById("progress"); p.value="500"; p.dispatchEvent(new Event("input",{bubbles:true})); p.dispatchEvent(new Event("change",{bubbles:true})); })()',
);
await sleep(900);
await phaseA2.close();

// ── 阶段 B：恢复列表、音量与播放位置 ──────────────────────────────────────
const phaseB = await launch([]);

check(
  "下次启动恢复播放列表",
  (await phaseB.waitForText("track-count", "3 首")) === "3 首",
  "列表 3 首",
);
check("恢复当前曲目", (await phaseB.text("now-name")) === lastTrackName, `当前曲目：${lastTrackName}`);
check("恢复后状态为停止", (await phaseB.text("status-pill")) === "停止", "状态：停止");
check("恢复音量", Math.abs((await phaseB.volume()) - 0.35) < 0.01, `音量：${await phaseB.volume()}`);
check("恢复后可直接播放", (await phaseB.disabled("btn-play")) === false, "播放按钮可用");

const restoredTime = await phaseB.waitForText("time-current", "00:06");
check("恢复上次播放位置", restoredTime === "00:06", `位置：${restoredTime}`);
const restoredProgress = String(
  await phaseB.evaluate('document.getElementById("progress").value'),
);
check("恢复进度条位置", restoredProgress === "500", `进度：${restoredProgress}`);

await phaseB.evaluate('document.getElementById("btn-stop").click()');
await sleep(300);
await phaseB.evaluate('document.getElementById("btn-clear").click()');
await sleep(800);
check("清空后回到空闲", (await phaseB.text("status-pill")) === "空闲", "状态：空闲");
check("清空后列表为空", (await phaseB.text("track-count")) === "0 首", "数量：0 首");
check("清空后播放按钮禁用", (await phaseB.disabled("btn-play")) === true, "播放按钮禁用");
await phaseB.evaluate('document.body.dispatchEvent(new KeyboardEvent("keydown",{key:" ",bubbles:true}))');
await sleep(300);
check("空列表点击播放不会崩溃", (await phaseB.text("status-pill")) === "空闲", "状态：空闲");
check(
  "空列表给出提示",
  (await phaseB.text("toast")).includes("播放列表为空"),
  `提示：${await phaseB.text("toast")}`,
);
await sleep(700);
await phaseB.close();

// ── 阶段 C：空列表与音量的持久化 ──────────────────────────────────────
const phaseC = await launch([]);
await sleep(1200);
check("清空后的列表被记住", (await phaseC.text("track-count")) === "0 首", "列表 0 首");
check("清空后的状态为空闲", (await phaseC.text("status-pill")) === "空闲", "状态：空闲");
check("音量仍然保持", Math.abs((await phaseC.volume()) - 0.35) < 0.01, `音量：${await phaseC.volume()}`);
await phaseC.close();

// ── 阶段 D：关闭窗口后进程完全退出 ────────────────────────────────────
const phaseD = await launch([]);
check("关闭窗口后进程退出", await phaseD.closeWindow(), "进程已退出");

// ── 阶段 E：命令行传入文件夹，递归导入音频 ───────────────────────────
const phaseE = await launch([path.join(root, "assets/samples")]);
check(
  "命令行打开文件夹",
  (await phaseE.waitForText("track-count", "3 首")) === "3 首",
  `列表 ${await phaseE.text("track-count")}`,
);
check("文件夹导入后可直接播放", (await phaseE.disabled("btn-play")) === false, "播放按钮可用");
await sleep(900); // 等待防抖保存完成
await phaseE.close();

// ── 阶段 F：从网址下载音频（本地 HTTP 服务，不依赖外网）────────────────
const downloadServer = Bun.serve({
  port: 0,
  fetch() {
    return new Response(Bun.file(samples[0]), { headers: { "content-type": "audio/mpeg" } });
  },
});

const phaseF = await launch([]);
await phaseF.waitForText("track-count", "3 首");
await phaseF.evaluate(`document.querySelector('.nav-item[data-view="online"]').click()`);
await phaseF.evaluate('document.getElementById("btn-download").click()');
check(
  "打开下载弹窗",
  (await phaseF.evaluate('document.getElementById("download-modal").hidden')) === false,
  "弹窗已显示",
);
await phaseF.evaluate(
  `(() => { const input=document.getElementById("download-url"); input.value="http://127.0.0.1:${downloadServer.port}/sample.mp3"; })()`,
);
await phaseF.evaluate('document.getElementById("btn-download-confirm").click()');
check(
  "在线下载加入列表",
  (await phaseF.waitForText("track-count", "4 首", 100)) === "4 首",
  `列表 ${await phaseF.text("track-count")}`,
);
const downloadedFiles = await readdir(downloadDir);
check(
  "下载文件已保存",
  downloadedFiles.includes("sample.mp3"),
  `文件：${downloadedFiles.join("，") || "无"}`,
);
check(
  "下载完成后弹窗关闭",
  (await phaseF.evaluate('document.getElementById("download-modal").hidden')) === true,
  "弹窗已关闭",
);
await phaseF.close();
downloadServer.stop(true);
await rm(downloadDir, { recursive: true, force: true }).catch(() => undefined);

check("运行期间无未捕获异常", runtimeErrors.length === 0, runtimeErrors.join("; ") || "无异常");

const failed = checks.filter((item) => !item.ok);
console.log(`\n共 ${checks.length} 项检查，失败 ${failed.length} 项`);

// 打包版 / 便携版的子进程可能比启动器活得久，测试结束后统一清理，避免占用用户目录。
killPackagedApp();

process.exit(failed.length === 0 ? 0 : 1);
