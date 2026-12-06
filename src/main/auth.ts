/**
 * 账号系统：本地邮箱注册 / 登录 + Google / GitHub 第三方登录。
 *
 * 设计取舍：
 * - 这是桌面播放器，不依赖远程后端。邮箱账号保存在 `%APPDATA%/ADOPLAY/accounts.json`，
 *   密码用 scrypt + 随机盐哈希，绝不保存明文；登录会话保存在 `session.json`。
 * - Google / GitHub 登录需要开发者自己的 OAuth Client ID（不能硬编码在开源项目里）。
 *   通过 `ADOPLAY_GOOGLE_CLIENT_ID` / `ADOPLAY_GITHUB_CLIENT_ID` 配置后即可使用：
 *   Google 使用 PKCE + 127.0.0.1 回环回调；GitHub 使用设备码流程（只需 client id）。
 * - 未配置时按钮会给出明确提示，邮箱注册始终可用。
 */
import { BrowserWindow, shell } from "electron";
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { appFetch, fetchErrorMessage } from "./http";
import type {
  AuthProvider,
  AuthResult,
  AuthUser,
  DeviceCodeInfo,
  OAuthProviders,
} from "../shared/types";
import { writeJsonAtomic } from "./files";
import { writeLog } from "./log";
import { loadSettings } from "./settings";

interface AccountRecord {
  id: string;
  email: string;
  name: string;
  provider: AuthProvider;
  createdAt: string;
  salt?: string;
  passwordHash?: string;
}

interface AccountsFile {
  version: 1;
  users: AccountRecord[];
}

interface SessionFile {
  userId: string;
}

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

let accountsFile = "";
let sessionFile = "";

export function initAuth(userData: string): void {
  accountsFile = path.join(userData, "accounts.json");
  sessionFile = path.join(userData, "session.json");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function publicUser(record: AccountRecord): AuthUser {
  return {
    id: record.id,
    email: record.email,
    name: record.name,
    provider: record.provider,
    createdAt: record.createdAt,
  };
}

async function loadAccounts(): Promise<AccountsFile> {
  try {
    const raw = await readFile(accountsFile, "utf8");
    const data = JSON.parse(raw) as Partial<AccountsFile>;
    if (!Array.isArray(data.users)) return { version: 1, users: [] };

    const users = data.users.filter((item): item is AccountRecord => {
      const record = item as Partial<AccountRecord>;
      return (
        typeof record.id === "string" &&
        typeof record.email === "string" &&
        typeof record.name === "string" &&
        typeof record.provider === "string" &&
        typeof record.createdAt === "string"
      );
    });

    return { version: 1, users };
  } catch {
    return { version: 1, users: [] };
  }
}

async function saveAccounts(data: AccountsFile): Promise<void> {
  await writeJsonAtomic(accountsFile, data);
}

async function readSession(): Promise<string> {
  try {
    const raw = await readFile(sessionFile, "utf8");
    const data = JSON.parse(raw) as Partial<SessionFile>;
    return typeof data.userId === "string" ? data.userId : "";
  } catch {
    return "";
  }
}

async function writeSession(userId: string): Promise<void> {
  await writeJsonAtomic(sessionFile, { userId } satisfies SessionFile);
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const derived = await scrypt(password, salt, 64);
  return derived.toString("hex");
}

async function verifyPassword(password: string, salt: string, expected: string): Promise<boolean> {
  const actual = await hashPassword(password, salt);
  const left = Buffer.from(actual, "hex");
  const right = Buffer.from(expected, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** 当前登录用户；未登录或会话失效返回 null。 */
export async function currentUser(): Promise<AuthUser | null> {
  const userId = await readSession();
  if (!userId) return null;

  const accounts = await loadAccounts();
  const record = accounts.users.find((item) => item.id === userId);
  if (!record) return null;
  return publicUser(record);
}

/** 邮箱注册。 */
export async function signUp(email: string, password: string, name: string): Promise<AuthResult> {
  const normalized = normalizeEmail(email);
  if (!validateEmail(normalized)) return { ok: false, error: "请输入有效的邮箱地址" };
  if (password.length < 6) return { ok: false, error: "密码至少需要 6 位" };

  const accounts = await loadAccounts();
  if (accounts.users.some((item) => normalizeEmail(item.email) === normalized)) {
    return { ok: false, error: "该邮箱已注册，请直接登录" };
  }

  const salt = randomBytes(16).toString("hex");
  const passwordHash = await hashPassword(password, salt);
  const record: AccountRecord = {
    id: randomUUID(),
    email: normalized,
    name: name.trim() || normalized.split("@")[0] || "ADOPLAY 用户",
    provider: "email",
    createdAt: new Date().toISOString(),
    salt,
    passwordHash,
  };

  accounts.users.push(record);
  await saveAccounts(accounts);
  await writeSession(record.id);
  await writeLog("INFO", "账号注册", normalized);
  return { ok: true, user: publicUser(record) };
}

/** 邮箱登录。 */
export async function signIn(email: string, password: string): Promise<AuthResult> {
  const normalized = normalizeEmail(email);
  if (!validateEmail(normalized)) return { ok: false, error: "请输入有效的邮箱地址" };
  if (!password) return { ok: false, error: "请输入密码" };

  const accounts = await loadAccounts();
  const record = accounts.users.find((item) => normalizeEmail(item.email) === normalized);
  if (!record) return { ok: false, error: "邮箱或密码不正确" };
  if (record.provider !== "email" || !record.salt || !record.passwordHash) {
    return { ok: false, error: `该邮箱使用 ${record.provider} 登录` };
  }

  if (!(await verifyPassword(password, record.salt, record.passwordHash))) {
    return { ok: false, error: "邮箱或密码不正确" };
  }

  await writeSession(record.id);
  await writeLog("INFO", "账号登录", normalized);
  return { ok: true, user: publicUser(record) };
}

export async function signOut(): Promise<void> {
  try {
    await writeJsonAtomic(sessionFile, { userId: "" } satisfies SessionFile);
  } catch {
    // 忽略退出时的写盘失败。
  }
  await writeLog("INFO", "账号退出", "");
}

/** 第三方登录成功后写入 / 复用本地账号。 */
async function signInWithOAuth(
  provider: "google" | "github",
  profile: { email: string; name: string },
): Promise<AuthResult> {
  const normalized = normalizeEmail(profile.email);
  if (!validateEmail(normalized)) {
    return { ok: false, error: "第三方账号没有返回可用的邮箱地址" };
  }

  const accounts = await loadAccounts();
  let record = accounts.users.find((item) => normalizeEmail(item.email) === normalized);

  if (!record) {
    record = {
      id: randomUUID(),
      email: normalized,
      name: profile.name.trim() || normalized.split("@")[0] || "ADOPLAY 用户",
      provider,
      createdAt: new Date().toISOString(),
    };
    accounts.users.push(record);
    await saveAccounts(accounts);
  }

  await writeSession(record.id);
  await writeLog("INFO", "第三方登录", `${provider} / ${normalized}`);
  return { ok: true, user: publicUser(record) };
}

export async function oauthProviders(): Promise<OAuthProviders> {
  const settings = await loadSettings();
  const googleId =
    process.env.ADOPLAY_GOOGLE_CLIENT_ID?.trim() || settings.googleClientId;
  const googleSecret =
    process.env.ADOPLAY_GOOGLE_CLIENT_SECRET?.trim() || settings.googleClientSecret;
  const githubId =
    process.env.ADOPLAY_GITHUB_CLIENT_ID?.trim() || settings.githubClientId;

  return {
    google: Boolean(googleId && googleSecret),
    github: Boolean(githubId),
  };
}

function base64Url(buffer: Buffer): string {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Google：OAuth 2.0 PKCE + 127.0.0.1 回环回调（桌面应用推荐方式）。 */
async function googleSignIn(): Promise<AuthResult> {
  const settings = await loadSettings();
  const clientId =
    process.env.ADOPLAY_GOOGLE_CLIENT_ID?.trim() || settings.googleClientId;
  const clientSecret =
    process.env.ADOPLAY_GOOGLE_CLIENT_SECRET?.trim() || settings.googleClientSecret;

  if (!clientId) {
    return {
      ok: false,
      error: "未配置 Google 登录，请联系应用提供者（或使用邮箱注册）",
    };
  }
  if (!clientSecret) {
    return {
      ok: false,
      error: "未配置 Google 客户端密钥，请联系应用提供者（或使用邮箱注册）",
    };
  }

  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash("sha256").update(verifier).digest());
  const state = base64Url(randomBytes(16));

  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address() as AddressInfo | null;
  const port = address ? address.port : 0;
  if (!port) {
    server.close();
    return { ok: false, error: "无法启动本地登录回调服务" };
  }

  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const codePromise = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      server.close();
      reject(new Error("登录超时，请重试"));
    }, 180000);

    server.on("request", (request, response) => {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
      if (url.pathname !== "/callback") {
        response.writeHead(404);
        response.end();
        return;
      }

      const error = url.searchParams.get("error");
      const code = url.searchParams.get("code");
      const returnedState = url.searchParams.get("state");

      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(
        "<!doctype html><meta charset='utf-8'><title>ADOPLAY</title>" +
          "<body style='font-family:sans-serif;padding:40px;background:#121212;color:#fff'>" +
          "<h2>登录完成</h2><p>可以关闭此窗口，回到 ADOPLAY。</p></body>",
      );

      clearTimeout(timer);
      server.close();

      if (error) reject(new Error(`Google 登录失败：${error}`));
      else if (!code || returnedState !== state) reject(new Error("登录回调校验失败"));
      else resolve(code);
    });
  });

  const authUrl =
    "https://accounts.google.com/o/oauth2/v2/auth?" +
    new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      prompt: "select_account",
    }).toString();

  try {
    await shell.openExternal(authUrl);
  } catch (error) {
    return { ok: false, error: `无法打开浏览器：${fetchErrorMessage(error)}` };
  }

  let code: string;
  try {
    code = await codePromise;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Google 登录失败" };
  }

  const tokenBody = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });

  let tokenResponse: Response;
  try {
    tokenResponse = await appFetch(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "ADOPLAY",
        },
        body: tokenBody.toString(),
      },
      20000,
    );
  } catch (error) {
    return { ok: false, error: `Google 令牌交换失败：${fetchErrorMessage(error)}` };
  }

  if (!tokenResponse.ok) {
    const text = await tokenResponse.text().catch(() => "");
    let detail = text;
    try {
      const json = JSON.parse(text) as { error?: string; error_description?: string };
      detail = json.error_description ?? json.error ?? text;
    } catch {
      // 非 JSON 错误页。
    }

    if (/redirect_uri_mismatch/i.test(detail)) {
      detail =
        "redirect_uri_mismatch：请使用「桌面应用」类型的 OAuth 客户端，或把 http://127.0.0.1 加入授权回调地址";
    } else if (/invalid_client/i.test(detail)) {
      detail = "invalid_client：Client ID 或 Client Secret 不正确，请到设置页重新填写";
    }

    return {
      ok: false,
      error: `Google 令牌交换失败（${tokenResponse.status}）：${detail.slice(0, 200) || "未知错误"}`,
    };
  }

  const token = (await tokenResponse.json()) as { access_token?: string };
  if (!token.access_token) return { ok: false, error: "Google 没有返回访问令牌" };

  let profileResponse: Response;
  try {
    profileResponse = await appFetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      { headers: { authorization: `Bearer ${token.access_token}`, "user-agent": "ADOPLAY" } },
      20000,
    );
  } catch (error) {
    return { ok: false, error: `无法读取 Google 账号信息：${fetchErrorMessage(error)}` };
  }
  if (!profileResponse.ok) return { ok: false, error: "无法读取 Google 账号信息" };

  const profile = (await profileResponse.json()) as { email?: string; name?: string };
  if (!profile.email) return { ok: false, error: "Google 账号没有公开邮箱" };

  return signInWithOAuth("google", {
    email: profile.email,
    name: profile.name ?? profile.email,
  });
}

/** GitHub：设备码流程（只需 client id，不需要 client secret）。 */
async function githubSignIn(): Promise<AuthResult> {
  const settings = await loadSettings();
  const clientId =
    process.env.ADOPLAY_GITHUB_CLIENT_ID?.trim() || settings.githubClientId;
  if (!clientId) {
    return {
      ok: false,
      error: "未配置 GitHub 登录，请联系应用提供者（或使用邮箱注册）",
    };
  }

  let codeResponse: Response;
  try {
    codeResponse = await appFetch(
      "https://github.com/login/device/code",
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "ADOPLAY",
        },
        body: new URLSearchParams({ client_id: clientId, scope: "read:user user:email" }).toString(),
      },
      20000,
    );
  } catch (error) {
    return { ok: false, error: `GitHub 设备码请求失败：${fetchErrorMessage(error)}` };
  }
  if (!codeResponse.ok) return { ok: false, error: "无法启动 GitHub 设备登录" };

  const device = (await codeResponse.json()) as {
    device_code?: string;
    user_code?: string;
    verification_uri?: string;
    expires_in?: number;
    interval?: number;
    error?: string;
  };
  if (!device.device_code || !device.user_code || !device.verification_uri) {
    return { ok: false, error: device.error ?? "GitHub 设备码获取失败" };
  }

  const info: DeviceCodeInfo = {
    userCode: device.user_code,
    verificationUri: device.verification_uri,
  };
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send("auth:device-code", info);
  }
  try {
    await shell.openExternal(device.verification_uri);
  } catch (error) {
    return { ok: false, error: `无法打开浏览器：${fetchErrorMessage(error)}` };
  }

  const deadline = Date.now() + (device.expires_in ?? 900) * 1000;
  let interval = Math.max(5, device.interval ?? 5) * 1000;
  let accessToken = "";

  while (Date.now() < deadline) {
    await sleep(interval);

    let tokenResponse: Response;
    try {
      tokenResponse = await appFetch(
        "https://github.com/login/oauth/access_token",
        {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/x-www-form-urlencoded",
            "user-agent": "ADOPLAY",
          },
          body: new URLSearchParams({
            client_id: clientId,
            device_code: device.device_code,
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          }).toString(),
        },
        20000,
      );
    } catch (error) {
      return { ok: false, error: `GitHub 登录请求失败：${fetchErrorMessage(error)}` };
    }

    const token = (await tokenResponse.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (token.access_token) {
      accessToken = token.access_token;
      break;
    }
    if (token.error === "authorization_pending") continue;
    if (token.error === "slow_down") {
      interval += 5000;
      continue;
    }
    if (token.error === "expired_token") return { ok: false, error: "GitHub 设备码已过期" };
    if (token.error === "access_denied") return { ok: false, error: "已取消 GitHub 登录" };
    return {
      ok: false,
      error: token.error_description ?? token.error ?? "GitHub 登录失败",
    };
  }

  if (!accessToken) return { ok: false, error: "GitHub 登录超时" };

  const headers = {
    authorization: `Bearer ${accessToken}`,
    accept: "application/vnd.github+json",
    "user-agent": "ADOPLAY",
  };

  let userResponse: Response;
  try {
    userResponse = await appFetch("https://api.github.com/user", { headers }, 20000);
  } catch (error) {
    return { ok: false, error: `无法读取 GitHub 账号信息：${fetchErrorMessage(error)}` };
  }
  if (!userResponse.ok) return { ok: false, error: "无法读取 GitHub 账号信息" };

  const user = (await userResponse.json()) as {
    login?: string;
    name?: string;
    email?: string;
  };

  let email = user.email ?? "";
  if (!email) {
    let emailsResponse: Response;
    try {
      emailsResponse = await appFetch("https://api.github.com/user/emails", { headers }, 20000);
    } catch {
      emailsResponse = new Response(null, { status: 500 });
    }
    if (emailsResponse.ok) {
      const emails = (await emailsResponse.json()) as {
        email?: string;
        primary?: boolean;
        verified?: boolean;
      }[];
      const primary = emails.find((item) => item.primary && item.verified) ?? emails[0];
      email = primary?.email ?? "";
    }
  }

  if (!email && user.login) email = `${user.login}@users.noreply.github.com`;
  if (!email) return { ok: false, error: "GitHub 账号没有可用的邮箱" };

  return signInWithOAuth("github", {
    email,
    name: user.name ?? user.login ?? email,
  });
}

/** 第三方登录入口。 */
export async function oauthSignIn(provider: "google" | "github"): Promise<AuthResult> {
  try {
    return provider === "google" ? await googleSignIn() : await githubSignIn();
  } catch (error) {
    const message = error instanceof Error ? error.message : "第三方登录失败";
    await writeLog("ERROR", "第三方登录失败", `${provider}：${message}`);
    return { ok: false, error: message };
  }
}
